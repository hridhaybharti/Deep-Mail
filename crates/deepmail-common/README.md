# `deepmail-common`

Shared Rust library every DeepMail service depends on. Centralises the
wire format, transport plumbing, error type, and small helpers that
otherwise duplicate across crates.

## What it provides

| Module | Purpose |
| --- | --- |
| `nats` | Canonical [`JobEnvelope`](src/nats.rs), `publish_job`, `ensure_stream`, `default_stream_config`, subject constants |
| `db` | `create_pool` — opinionated `PgPool` factory with prod-leaning defaults |
| `config` | `load_config<T>(prefix)` — typed env-var loader (uses the `config` crate) |
| `retry` | `retry_with_backoff(label, RetryPolicy, op)` for boot-time reconnect loops |
| `error` | `DeepMailError` — service-wide error type, with `From` for sqlx / async-nats / tonic / serde_json |
| `proto` | `tonic`-generated types for every service (`auth`, `dkim`, `geo`, …) |

## Canonical envelope: `JobEnvelope`

Every NATS message on `deepmail.*` is a JSON-encoded `JobEnvelope`.
Routing core is required (`trace_id`, `email_id`, `tenant_id`,
`published_at`); every other field is optional and stage-specific:

```rust
JobEnvelope {
    trace_id: Uuid,            // set once by ingest, propagated unchanged
    email_id: Uuid,
    tenant_id: Uuid,
    user_id: Option<Uuid>,
    published_at: DateTime<Utc>,
    s3_bucket: Option<String>,
    s3_key: Option<String>,
    sha256: Option<String>,
    quarantine_name: Option<String>,
    original_filename: Option<String>,
    file_size_bytes: Option<i64>,
    parsed_email_id: Option<Uuid>,
    attachment_ids: Option<Vec<Uuid>>,
    hop_count: Option<usize>,
    analysis_id: Option<Uuid>,
    overall_risk_score: Option<f32>,
    sender_spoofing_likely: Option<bool>,
    extra: serde_json::Value,
}
```

Each hop calls `envelope.forward()` to copy the envelope, refresh
`published_at`, and overwrite stage-relevant fields.

`JobEnvelope::from_bytes` falls back to the legacy nested envelope
(`{ email_id, tenant_id, user_id, trace_id, created_at, payload }`)
when present, so older publishers keep working during migration.

## Stream config

`ensure_stream(&js)` creates the canonical `DEEPMAIL` stream with
production-leaning defaults:

| Field | Value |
| --- | --- |
| `subjects` | `deepmail.>` |
| `retention` | `Limits` (multi-consumer compatible) |
| `storage` | `File` (durable across restarts) |
| `max_age` | 7 days |
| `max_bytes` | 10 GiB |
| `duplicate_window` | 120 s |
| `num_replicas` | 1 (override for HA) |

## Retry helper

```rust
use deepmail_common::retry::{retry_with_backoff, RetryPolicy};

let pool = retry_with_backoff(
    "postgres connect",
    RetryPolicy::default(),
    || async { sqlx::PgPool::connect(&url).await },
).await?;
```

Defaults: 10 attempts, 500 ms initial delay, ×2 multiplier, capped at
10 s — total wall-clock at full exhaust ≈ 60 s. Use this on every
network-dependent boot step (DB, NATS, `ensure_stream`, etc.).

## How services use it

All four built services (`deepmail-ingest`, `deepmail-parser`,
`deepmail-header`, plus older `deepmail-auth`/`deepmail-tenant`) depend
on this crate. The pattern in every `main.rs`:

1. `Config::from_env()` — typed config
2. `retry_with_backoff(...)` for DB + NATS connect
3. `sqlx::migrate!` against the pool
4. `deepmail_common::nats::create_jetstream` + `ensure_stream`
5. Hand off to the service's consumer / HTTP handler

## Read next

- [`src/nats.rs`](src/nats.rs) — envelope + helpers
- [`src/retry.rs`](src/retry.rs) — backoff loop
- [`proto/`](proto/) — gRPC contracts
