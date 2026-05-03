# DeepMail Backend Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the remaining P0 security gap (tenant validation with 60 s Redis cache), add per-tenant rate limiting, ClamAV scan stub, header consumer idempotency, and centralize the shared shutdown signal — zero pipeline topology changes.

**Architecture:** New shared code lands in `deepmail-common` (shutdown signal, tenant proto). `deepmail-tenant` gets a minimal `ValidateMember` gRPC RPC wired onto its existing `grpc_addr`. `deepmail-ingest` adds a Redis-backed `TenantClient` and a per-tenant upload rate check in the upload hot path. The ClamAV stub is synchronous (EICAR prefix detection), interface-stable for a real clamd TCP integration later.

**Tech Stack:** Rust 2021, tokio, tonic 0.11, prost 0.12, async-nats 0.35, sqlx 0.7, redis 0.24, axum 0.7, tower-governor 0.4

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `crates/deepmail-common/src/shutdown.rs` | CREATE | Single `shutdown_signal()` fn for all services |
| `crates/deepmail-common/src/lib.rs` | MODIFY | `pub mod shutdown` |
| `crates/deepmail-common/proto/tenant.proto` | CREATE | `TenantService.ValidateMember` RPC definition |
| `crates/deepmail-common/build.rs` | MODIFY | Add `tenant.proto` to compile list |
| `crates/deepmail-header/src/db/cleanup.rs` | CREATE | Atomic purge of all header rows for one email |
| `crates/deepmail-header/src/db/mod.rs` | MODIFY | `pub mod cleanup` |
| `crates/deepmail-header/src/consumer.rs` | MODIFY | Call `cleanup::purge_email_data` before `persist_results` |
| `crates/deepmail-tenant/src/grpc.rs` | CREATE | Tonic `TenantService` impl |
| `crates/deepmail-tenant/src/main.rs` | MODIFY | Spawn gRPC server on `config.grpc_addr` |
| `crates/deepmail-ingest/Cargo.toml` | MODIFY | Add redis, tonic deps |
| `crates/deepmail-ingest/src/config.rs` | MODIFY | `tenant_grpc_addr`, `redis_url`, `rate_limit_tenant_per_minute` |
| `crates/deepmail-ingest/src/tenant.rs` | CREATE | `TenantClient` — gRPC + Redis cache |
| `crates/deepmail-ingest/src/scanner.rs` | CREATE | `scan_bytes()` — EICAR stub |
| `crates/deepmail-ingest/src/handlers/mod.rs` | MODIFY | Add `tenant_client`, `redis` to `AppState` |
| `crates/deepmail-ingest/src/handlers/upload.rs` | MODIFY | Tenant check + rate limit + AV scan |
| `crates/deepmail-ingest/src/main.rs` | MODIFY | Init TenantClient/Redis, use common shutdown |
| `crates/deepmail-parser/src/main.rs` | MODIFY | Use common shutdown |
| `crates/deepmail-header/src/main.rs` | MODIFY | Use common shutdown |

---

## Task 1: Centralize shutdown_signal in deepmail-common

**Files:**
- Create: `crates/deepmail-common/src/shutdown.rs`
- Modify: `crates/deepmail-common/src/lib.rs`
- Modify: `crates/deepmail-ingest/src/main.rs`
- Modify: `crates/deepmail-parser/src/main.rs`
- Modify: `crates/deepmail-header/src/main.rs`

- [ ] **Step 1: Create `crates/deepmail-common/src/shutdown.rs`**

```rust
use tokio::signal;

pub async fn shutdown_signal() {
    let ctrl_c = async {
        signal::ctrl_c()
            .await
            .expect("failed to install Ctrl+C handler");
    };

    #[cfg(unix)]
    let terminate = async {
        signal::unix::signal(signal::unix::SignalKind::terminate())
            .expect("failed to install SIGTERM handler")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }

    tracing::info!("shutdown signal received");
}
```

- [ ] **Step 2: Expose module in `crates/deepmail-common/src/lib.rs`**

Add this line directly after `pub mod retry;`:
```rust
pub mod shutdown;
```

- [ ] **Step 3: Remove local shutdown_signal from `crates/deepmail-ingest/src/main.rs`**

Delete the entire `async fn shutdown_signal() { ... }` function (lines ~174-204). At its call site in `.with_graceful_shutdown(shutdown_signal())`, replace with:
```rust
.with_graceful_shutdown(deepmail_common::shutdown::shutdown_signal())
```

- [ ] **Step 4: Remove local shutdown_signal from `crates/deepmail-parser/src/main.rs`**

Delete the `async fn shutdown_signal() { ... }` function (lines ~143-171). At the call site where the future is passed to `consumer::run_consumer(pool, ingest_pool, s3, js, config.clone(), shutdown_signal())`, replace `shutdown_signal()` with:
```rust
deepmail_common::shutdown::shutdown_signal()
```

- [ ] **Step 5: Remove local shutdown_signal from `crates/deepmail-header/src/main.rs`**

Same pattern: delete local function (lines ~134-162), replace `shutdown_signal()` at the `consumer::run_consumer(...)` call site with:
```rust
deepmail_common::shutdown::shutdown_signal()
```

- [ ] **Step 6: Compile check**

```bash
cd D:/Project/deep-mail/beta-main
cargo check -p deepmail-common -p deepmail-ingest -p deepmail-parser -p deepmail-header 2>&1
```

Expected: no errors. Clean up any unused-import warnings from the removed functions.

- [ ] **Step 7: Commit**

```bash
git add crates/deepmail-common/src/shutdown.rs \
        crates/deepmail-common/src/lib.rs \
        crates/deepmail-ingest/src/main.rs \
        crates/deepmail-parser/src/main.rs \
        crates/deepmail-header/src/main.rs
git commit -m "refactor: centralize shutdown_signal in deepmail-common"
```

---

## Task 2: Header consumer idempotency

**Files:**
- Create: `crates/deepmail-header/src/db/cleanup.rs`
- Modify: `crates/deepmail-header/src/db/mod.rs`
- Modify: `crates/deepmail-header/src/consumer.rs`

Context: The header migration (`migrations/deepmail-header/0001_init_header.sql`) has six tables. FK order for safe deletion (child before parent):
`mta_fingerprints` and `header_findings` reference `header_analyses(id)` → delete them first.
`dns_lookups` and `time_anomalies` reference `email_id` only → safe to delete anytime.
`header_analyses` is the root → delete last.

- [ ] **Step 1: Create `crates/deepmail-header/src/db/cleanup.rs`**

```rust
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

pub async fn purge_email_data(pool: &PgPool, email_id: Uuid) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;

    sqlx::query!(
        "DELETE FROM mta_fingerprints WHERE email_id = $1",
        email_id
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query!(
        "DELETE FROM header_findings WHERE email_id = $1",
        email_id
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query!(
        "DELETE FROM dns_lookups WHERE email_id = $1",
        email_id
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query!(
        "DELETE FROM time_anomalies WHERE email_id = $1",
        email_id
    )
    .execute(&mut *tx)
    .await?;

    sqlx::query!(
        "DELETE FROM header_analyses WHERE email_id = $1",
        email_id
    )
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    tracing::debug!(%email_id, "purged stale header data before re-analysis");
    Ok(())
}
```

- [ ] **Step 2: Expose module in `crates/deepmail-header/src/db/mod.rs`**

The file currently declares `pub mod header_analysis;` and `pub mod parser_reader;`. Add:
```rust
pub mod cleanup;
```

- [ ] **Step 3: Call purge in `crates/deepmail-header/src/consumer.rs`**

In `process_message()`, find the point just before `db::header_analysis::persist_results(...)` is called. Add immediately before it:

```rust
db::cleanup::purge_email_data(pool, envelope.email_id).await?;
```

This wipes any partial write from a previous attempt before re-running the analysis.

- [ ] **Step 4: Compile check**

```bash
cd D:/Project/deep-mail/beta-main
cargo check -p deepmail-header 2>&1
```

Expected: no errors. Note: `sqlx::query!` macros need a live DATABASE_URL at compile time. If `SQLX_OFFLINE=true` is set in the environment, compile will succeed using the cached `.sqlx/` query data. If it fails with "offline mode requires a .sqlx/ cache entry", run:
```bash
SQLX_OFFLINE=true cargo check -p deepmail-header 2>&1
```
And add the new queries to the offline cache later with `cargo sqlx prepare`.

- [ ] **Step 5: Commit**

```bash
git add crates/deepmail-header/src/db/cleanup.rs \
        crates/deepmail-header/src/db/mod.rs \
        crates/deepmail-header/src/consumer.rs
git commit -m "fix: add idempotent purge to header consumer before re-analysis"
```

---

## Task 3: Define tenant.proto and generate client code

**Files:**
- Create: `crates/deepmail-common/proto/tenant.proto`
- Modify: `crates/deepmail-common/build.rs`
- Modify: `crates/deepmail-common/src/lib.rs`

- [ ] **Step 1: Create `crates/deepmail-common/proto/tenant.proto`**

```proto
syntax = "proto3";

package deepmail.tenant;

// TenantService provides tenant and membership validation for internal services.
service TenantService {
    // ValidateMember checks that a (tenant_id, user_id) pair belongs to an
    // active tenant. Called by deepmail-ingest on every upload.
    rpc ValidateMember (ValidateMemberRequest) returns (ValidateMemberResponse);
}

message ValidateMemberRequest {
    string tenant_id = 1;
    string user_id   = 2;
}

message ValidateMemberResponse {
    bool   valid         = 1;
    string error_message = 2;
}
```

- [ ] **Step 2: Add `tenant.proto` to `crates/deepmail-common/build.rs`**

Open build.rs. Find the array of proto file paths passed to `tonic_build` (currently 17 entries: auth.proto through scoring.proto). Add `"proto/tenant.proto"` to that array. The exact edit depends on how the array is structured; add it at the end before the closing bracket.

If the build also passes proto names to a FileDescriptorSet list, add `"tenant"` there too.

- [ ] **Step 3: Expose generated module in `crates/deepmail-common/src/lib.rs`**

Find the `pub mod proto { ... }` block. Add inside it, mirroring the pattern for existing modules:
```rust
pub mod tenant {
    tonic::include_proto!("deepmail.tenant");
}
```

- [ ] **Step 4: Build deepmail-common**

```bash
cd D:/Project/deep-mail/beta-main
cargo build -p deepmail-common 2>&1
```

Expected: no errors. The generated types `deepmail_common::proto::tenant::ValidateMemberRequest`, `ValidateMemberResponse`, `tenant_service_client::TenantServiceClient`, and `tenant_service_server::TenantServiceServer` should now exist.

- [ ] **Step 5: Commit**

```bash
git add crates/deepmail-common/proto/tenant.proto \
        crates/deepmail-common/build.rs \
        crates/deepmail-common/src/lib.rs
git commit -m "feat: add tenant.proto — ValidateMember RPC"
```

---

## Task 4: Wire TenantService gRPC server in deepmail-tenant

**Files:**
- Create: `crates/deepmail-tenant/src/grpc.rs`
- Modify: `crates/deepmail-tenant/src/main.rs`

Context: `deepmail-tenant` already has:
- `config.grpc_addr` populated from `DEEPMAIL_TENANT_GRPC_ADDR` env var
- `service::TenantServiceHandler` with `get_tenant(pool, tenant_id)` and `get_member_role(pool, tenant_id, user_id)`
- `tonic` as a dependency in its Cargo.toml

- [ ] **Step 1: Read `crates/deepmail-tenant/src/service.rs` and `crates/deepmail-tenant/src/db/`**

Open and read `service.rs` to confirm the exact method signatures and return types of `get_tenant` and `get_member_role`. Read the db/ module files to understand the returned structs (particularly the `status` field on the tenant struct).

- [ ] **Step 2: Create `crates/deepmail-tenant/src/grpc.rs`**

Adjust the method calls below if the actual signatures from Step 1 differ — the logic stays the same.

```rust
use std::sync::Arc;

use sqlx::PgPool;
use tonic::{Request, Response, Status};
use uuid::Uuid;

use deepmail_common::proto::tenant::{
    tenant_service_server::TenantService, ValidateMemberRequest, ValidateMemberResponse,
};

use crate::service::TenantServiceHandler;

pub struct TenantGrpcServer {
    pub handler: Arc<TenantServiceHandler>,
    pub pool: Arc<PgPool>,
}

#[tonic::async_trait]
impl TenantService for TenantGrpcServer {
    async fn validate_member(
        &self,
        request: Request<ValidateMemberRequest>,
    ) -> Result<Response<ValidateMemberResponse>, Status> {
        let req = request.into_inner();

        let tenant_id = Uuid::parse_str(&req.tenant_id)
            .map_err(|_| Status::invalid_argument("tenant_id: not a valid UUID"))?;
        let user_id = Uuid::parse_str(&req.user_id)
            .map_err(|_| Status::invalid_argument("user_id: not a valid UUID"))?;

        // Tenant must exist and be active.
        let tenant_ok = self
            .handler
            .get_tenant(&self.pool, tenant_id)
            .await
            .map(|t| t.status.as_str() == "active")
            .unwrap_or(false);

        if !tenant_ok {
            return Ok(Response::new(ValidateMemberResponse {
                valid: false,
                error_message: "tenant not found or not active".into(),
            }));
        }

        // User must be a member.
        let is_member = self
            .handler
            .get_member_role(&self.pool, tenant_id, user_id)
            .await
            .is_ok();

        Ok(Response::new(ValidateMemberResponse {
            valid: is_member,
            error_message: if is_member {
                String::new()
            } else {
                "user is not a member of this tenant".into()
            },
        }))
    }
}
```

- [ ] **Step 3: Spawn gRPC server in `crates/deepmail-tenant/src/main.rs`**

After the pool is created and before `axum::serve(...)`, add the gRPC server spawn. Insert at the appropriate location in main():

```rust
// ── gRPC server ───────────────────────────────────────────────
{
    use deepmail_common::proto::tenant::tenant_service_server::TenantServiceServer;
    use crate::grpc::TenantGrpcServer;

    let grpc_server = TenantGrpcServer {
        handler: Arc::new(crate::service::TenantServiceHandler),
        pool: pool.clone(),
    };
    let grpc_addr: std::net::SocketAddr = config
        .grpc_addr
        .parse()
        .expect("DEEPMAIL_TENANT_GRPC_ADDR is not a valid socket address");

    tokio::spawn(async move {
        tracing::info!(%grpc_addr, "tenant gRPC server listening");
        tonic::transport::Server::builder()
            .add_service(TenantServiceServer::new(grpc_server))
            .serve(grpc_addr)
            .await
            .expect("tenant gRPC server crashed");
    });
}
```

Also add `mod grpc;` at the top of main.rs alongside the other `mod` declarations.

- [ ] **Step 4: Build deepmail-tenant**

```bash
cd D:/Project/deep-mail/beta-main
cargo build -p deepmail-tenant 2>&1
```

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add crates/deepmail-tenant/src/grpc.rs \
        crates/deepmail-tenant/src/main.rs
git commit -m "feat: wire ValidateMember gRPC server in deepmail-tenant"
```

---

## Task 5: TenantClient with Redis cache in deepmail-ingest

**Files:**
- Modify: `crates/deepmail-ingest/Cargo.toml`
- Modify: `crates/deepmail-ingest/src/config.rs`
- Create: `crates/deepmail-ingest/src/tenant.rs`
- Modify: `crates/deepmail-ingest/src/handlers/mod.rs`
- Modify: `crates/deepmail-ingest/src/main.rs`

- [ ] **Step 1: Add deps to `crates/deepmail-ingest/Cargo.toml`**

In `[dependencies]`, add:
```toml
tonic    = { workspace = true }
redis    = { version = "0.24", features = ["tokio-comp", "connection-manager"] }
```

(`redis` is not a workspace dep, so use a version string directly. `tonic` is a workspace dep.)

- [ ] **Step 2: Add three fields to `crates/deepmail-ingest/src/config.rs`**

In the `Config` struct, add:
```rust
pub tenant_grpc_addr: String,
pub redis_url: String,
pub rate_limit_tenant_per_minute: u32,
```

In the loader function (using the same `required_string` / `optional_u32` helpers already present), add:
```rust
tenant_grpc_addr: required_string("DEEPMAIL_TENANT_GRPC_ADDR")?,
redis_url: required_string("DEEPMAIL_REDIS_URL")?,
rate_limit_tenant_per_minute: optional_u32("DEEPMAIL_INGEST_RATE_LIMIT_TENANT_PER_MINUTE", 60)?,
```

- [ ] **Step 3: Create `crates/deepmail-ingest/src/tenant.rs`**

```rust
use std::sync::Arc;

use redis::aio::ConnectionManager;
use tonic::transport::Channel;
use uuid::Uuid;

use deepmail_common::proto::tenant::{
    tenant_service_client::TenantServiceClient, ValidateMemberRequest,
};

use crate::error::AppError;

pub struct TenantClient {
    grpc: TenantServiceClient<Channel>,
    redis: Arc<ConnectionManager>,
}

impl TenantClient {
    pub async fn connect(grpc_addr: &str, redis_url: &str) -> Result<Self, anyhow::Error> {
        let channel = Channel::from_shared(grpc_addr.to_string())?
            .connect()
            .await?;
        let grpc = TenantServiceClient::new(channel);

        let client = redis::Client::open(redis_url)?;
        let redis = Arc::new(ConnectionManager::new(client).await?);

        Ok(Self { grpc, redis })
    }

    pub async fn validate_member(
        &self,
        tenant_id: Uuid,
        user_id: Uuid,
    ) -> Result<bool, AppError> {
        let key = format!("deepmail:tenant:member:{}:{}", tenant_id, user_id);
        let mut conn = self.redis.clone();

        // Cache hit.
        let cached: Option<u8> = redis::cmd("GET")
            .arg(&key)
            .query_async(&mut conn)
            .await
            .unwrap_or(None);
        if let Some(v) = cached {
            return Ok(v == 1);
        }

        // Cache miss — gRPC call.
        let mut grpc = self.grpc.clone();
        let resp = grpc
            .validate_member(ValidateMemberRequest {
                tenant_id: tenant_id.to_string(),
                user_id: user_id.to_string(),
            })
            .await
            .map_err(|e| AppError::Internal(format!("tenant-grpc: {e}")))?
            .into_inner();

        // Write result to cache (TTL 60 s).
        let _: Result<(), _> = redis::cmd("SETEX")
            .arg(&key)
            .arg(60u64)
            .arg(u8::from(resp.valid))
            .query_async(&mut conn)
            .await;

        Ok(resp.valid)
    }

    /// Expose the Redis manager for use by the rate limiter.
    pub fn redis(&self) -> Arc<ConnectionManager> {
        self.redis.clone()
    }
}
```

- [ ] **Step 4: Add `tenant_client` and `redis` to `AppState` in `crates/deepmail-ingest/src/handlers/mod.rs`**

Add two imports at the top:
```rust
use crate::tenant::TenantClient;
use redis::aio::ConnectionManager;
```

Add two fields to `AppState`:
```rust
pub tenant_client: Arc<TenantClient>,
pub redis: Arc<ConnectionManager>,
```

- [ ] **Step 5: Declare the new module and initialize TenantClient in `crates/deepmail-ingest/src/main.rs`**

Add `mod tenant;` at the top alongside other `mod` declarations.

After the existing NATS JetStream setup block, add:

```rust
// ── Tenant gRPC client + Redis ────────────────────────────────
let tenant_client = deepmail_common::retry::retry_with_backoff(
    "tenant-grpc + redis connect",
    deepmail_common::retry::RetryPolicy::default(),
    || async {
        crate::tenant::TenantClient::connect(
            &config.tenant_grpc_addr,
            &config.redis_url,
        )
        .await
    },
)
.await
.expect("could not connect to deepmail-tenant gRPC or Redis");
let tenant_client = std::sync::Arc::new(tenant_client);
let redis = tenant_client.redis();
```

In the `AppState { ... }` construction, add:
```rust
tenant_client: tenant_client.clone(),
redis,
```

- [ ] **Step 6: Build deepmail-ingest**

```bash
cd D:/Project/deep-mail/beta-main
cargo build -p deepmail-ingest 2>&1
```

Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add crates/deepmail-ingest/Cargo.toml \
        crates/deepmail-ingest/src/config.rs \
        crates/deepmail-ingest/src/tenant.rs \
        crates/deepmail-ingest/src/handlers/mod.rs \
        crates/deepmail-ingest/src/main.rs
git commit -m "feat: add Redis-backed TenantClient to deepmail-ingest"
```

---

## Task 6: Tenant validation + per-tenant rate limit in upload handler

**Files:**
- Modify: `crates/deepmail-ingest/src/handlers/upload.rs`

- [ ] **Step 1: Add tenant membership check after JWT extraction**

In `upload()`, after `let tenant_id = claims.tenant_id;` (line ~66) and before the multipart read step, insert:

```rust
// ── Tenant validation ─────────────────────────────────────────
{
    let ok = state
        .tenant_client
        .validate_member(tenant_id, claims.sub)
        .await
        .map_err(|e| {
            tracing::warn!(%tenant_id, error = %e, "tenant validation unavailable");
            AppError::Internal("tenant validation unavailable".into())
        })?;
    if !ok {
        return Err(AppError::Unauthorized);
    }
}
```

`claims.sub` is `Uuid` per `crate::auth::Claims`. `AppError::Unauthorized` is the existing variant for JWT/auth failures.

- [ ] **Step 2: Add per-tenant upload rate check immediately after the tenant validation block**

```rust
// ── Per-tenant rate limit ─────────────────────────────────────
{
    let window = chrono::Utc::now().timestamp() / 60;
    let key = format!("deepmail:ingest:rate:{}:{}", tenant_id, window);
    let mut conn = state.redis.clone();

    let count: i64 = redis::cmd("INCR")
        .arg(&key)
        .query_async(&mut conn)
        .await
        .unwrap_or(0);

    if count == 1 {
        // Set expiry on first increment; 120 s keeps the key alive for the
        // full current minute plus one extra minute as buffer.
        let _: Result<(), _> = redis::cmd("EXPIRE")
            .arg(&key)
            .arg(120u64)
            .query_async(&mut conn)
            .await;
    }

    if count > state.config.rate_limit_tenant_per_minute as i64 {
        return Err(AppError::BadRequest(format!(
            "rate limit exceeded — {} uploads/min max per tenant",
            state.config.rate_limit_tenant_per_minute
        )));
    }
}
```

Add to the imports at the top of upload.rs:
```rust
use redis; // needed for redis::cmd
```

(If `use redis` already comes in via a re-export, just ensure `redis::cmd` resolves.)

- [ ] **Step 3: Compile check**

```bash
cd D:/Project/deep-mail/beta-main
cargo check -p deepmail-ingest 2>&1
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add crates/deepmail-ingest/src/handlers/upload.rs
git commit -m "feat: enforce tenant membership and per-tenant rate limit on upload"
```

---

## Task 7: ClamAV scan stub

**Files:**
- Create: `crates/deepmail-ingest/src/scanner.rs`
- Modify: `crates/deepmail-ingest/src/main.rs` (add `mod scanner`)
- Modify: `crates/deepmail-ingest/src/handlers/upload.rs`

- [ ] **Step 1: Create `crates/deepmail-ingest/src/scanner.rs`**

```rust
use bytes::Bytes;

pub enum ScanOutcome {
    Clean,
    Infected { signature: String },
}

/// Byte-level file scan. Currently detects the EICAR antivirus test string
/// only. Drop-in replacement: connect to clamd via TCP and forward `bytes`
/// when a real ClamAV daemon is available.
pub fn scan_bytes(bytes: &Bytes) -> ScanOutcome {
    // The EICAR test file begins with this exact prefix (backslash is literal).
    const EICAR: &[u8] = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR";
    if bytes.windows(EICAR.len()).any(|w| w == EICAR) {
        return ScanOutcome::Infected {
            signature: "EICAR-Test-File".to_string(),
        };
    }
    ScanOutcome::Clean
}
```

- [ ] **Step 2: Register the module in `crates/deepmail-ingest/src/main.rs`**

Add alongside the other `mod` declarations:
```rust
mod scanner;
```

- [ ] **Step 3: Call `scanner::scan_bytes` in `upload()` after file bytes are read**

In `upload.rs`, after `let (bytes, filename) = read_file_field(&mut multipart).await?;` and before the validation pipeline call, add:

```rust
// ── AV scan ───────────────────────────────────────────────────
if let crate::scanner::ScanOutcome::Infected { signature } =
    crate::scanner::scan_bytes(&bytes)
{
    tracing::warn!(%tenant_id, %filename, %signature, "upload rejected: malware detected");
    return Err(AppError::ValidationFailed(format!("malware detected: {signature}")));
}
```

- [ ] **Step 4: Build deepmail-ingest**

```bash
cd D:/Project/deep-mail/beta-main
cargo build -p deepmail-ingest 2>&1
```

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add crates/deepmail-ingest/src/scanner.rs \
        crates/deepmail-ingest/src/main.rs \
        crates/deepmail-ingest/src/handlers/upload.rs
git commit -m "feat: add ClamAV scan stub (EICAR detection) to ingest upload"
```

---

## Self-Review

**Spec coverage:**
- ✅ #6 Tenant validation — Tasks 3, 4, 5, 6
- ✅ #10 Per-tenant rate limiting — Task 6 Step 2
- ✅ #11 ClamAV scan stub — Task 7
- ✅ Header idempotency improvisation — Task 2
- ✅ Shutdown centralization improvisation — Task 1

**Type consistency across tasks:**
- `AppError` in `cleanup.rs` (Task 2) matches what `header_analysis.rs` uses — both are `crate::error::AppError`
- `AppError` in `tenant.rs` and `upload.rs` (Tasks 5–6) match `crates/deepmail-ingest/src/error.rs` — same type
- `TenantClient` defined in Task 5, referenced in Tasks 5–6 — consistent
- `ConnectionManager` referenced in `AppState` (Task 5) and `upload.rs` (Task 6) both as `Arc<redis::aio::ConnectionManager>`

**Items NOT in this plan** (follow-on plans):
- #15 W3C Trace Context / OpenTelemetry propagation
- #17 E2E integration test
- #12 Secrets documentation + #18 Migration ops docs
- #19 Frontend live status dashboard
- #20 `examples/` folder + #21 Per-crate READMEs
