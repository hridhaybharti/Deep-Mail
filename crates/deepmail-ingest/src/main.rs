//! deepmail-ingest — File Upload & Quarantine Service
//!
//! HTTP server with two endpoints:
//!   - POST /api/v1/upload  → multipart/form-data, JWT-protected
//!   - GET  /health         → liveness probe
//!
//! Boots: tracing → config → DB pool + migrations → JWT key → S3 client →
//! NATS JetStream → axum router → graceful-shutdown serve.

use std::{net::SocketAddr, sync::Arc};

use axum::{
    routing::{get, post},
    Router,
};
use deepmail_common::retry::{retry_with_backoff, RetryPolicy};
use tower_governor::{governor::GovernorConfigBuilder, GovernorLayer};
use tower_http::{cors::CorsLayer, trace::TraceLayer};
use tracing::info;

mod auth;
mod config;
mod db;
mod error;
mod handlers;
mod nats;
mod s3;
mod scanner;
mod tenant;
mod validation;

use crate::handlers::AppState;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // ── Tracing ──────────────────────────────────────────────────
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "deepmail_ingest=info,tower_http=info".into()),
        )
        .with_current_span(true)
        .init();

    let config = config::Config::from_env()
        .map_err(|e| anyhow::anyhow!("config error: {e}"))?;
    let config = Arc::new(config);

    info!(service = %config.service_name, "starting");

    // ── DB pool + migrations ─────────────────────────────────────
    let pool = retry_with_backoff(
        "ingest-db connect",
        RetryPolicy::default(),
        || async {
            sqlx::postgres::PgPoolOptions::new()
                .max_connections(config.db_max_connections)
                .min_connections(config.db_min_connections)
                .acquire_timeout(std::time::Duration::from_secs(30))
                .idle_timeout(Some(std::time::Duration::from_secs(600)))
                .max_lifetime(Some(std::time::Duration::from_secs(1800)))
                .test_before_acquire(true)
                .connect(&config.database_url)
                .await
        },
    )
    .await
    .map_err(|e| anyhow::anyhow!("db pool error: {e}"))?;
    let pool = Arc::new(pool);

    if config.migrate_on_start {
        sqlx::migrate!("../../migrations/deepmail-ingest")
            .run(pool.as_ref())
            .await
            .map_err(|e| anyhow::anyhow!("migration error: {e}"))?;
        info!("database migrations applied");
    } else {
        info!("MIGRATE_ON_START=false — skipping in-process migrations");
    }

    // ── JWT public key ───────────────────────────────────────────
    let jwt_key = auth::build_decoding_key(&config.jwt_public_key_pem)
        .map_err(|e| anyhow::anyhow!("JWT key error: {e}"))?;
    let jwt_key = Arc::new(jwt_key);
    info!("JWT public key loaded");

    // ── S3 client ────────────────────────────────────────────────
    let s3_client = Arc::new(s3::create_s3_client(&config).await);
    info!(
        endpoint = %config.s3_endpoint,
        bucket = %config.s3_bucket,
        "S3 client initialised"
    );

    // ── NATS JetStream ───────────────────────────────────────────
    let jetstream = retry_with_backoff(
        "nats jetstream init",
        RetryPolicy::default(),
        || async { nats::create_jetstream(&config).await },
    )
    .await
    .map(Arc::new)
    .map_err(|e| anyhow::anyhow!("NATS connect error: {e}"))?;
    info!(url = %config.nats_url, "NATS JetStream connected");

    // ── Metrics ──────────────────────────────────────────────────
    let metrics = deepmail_common::metrics::install_prometheus_recorder();

    // ── Tenant gRPC client + Redis ────────────────────────────────
    let tenant_client = retry_with_backoff(
        "tenant-grpc + redis connect",
        RetryPolicy::default(),
        || async {
            crate::tenant::TenantClient::connect(
                &config.tenant_grpc_addr,
                &config.redis_url,
            )
            .await
        },
    )
    .await
    .map_err(|e| anyhow::anyhow!("tenant/redis connect error: {e}"))?;
    let tenant_client = Arc::new(tenant_client);
    let redis = tenant_client.redis();

    // ── App state ────────────────────────────────────────────────
    let state = Arc::new(AppState {
        pool: Arc::clone(&pool),
        config: Arc::clone(&config),
        s3_client,
        jetstream,
        jwt_decoding_key: jwt_key,
        metrics,
        tenant_client,
        redis,
    });

    // ── Router ───────────────────────────────────────────────────
    // Body limit: max upload + 64KB of multipart overhead.
    let max_body = config
        .max_upload_bytes()
        .saturating_add(64 * 1024) as usize;

    // Per-IP rate limiter (tower-governor). Applied as its own router
    // layer scoped to the upload route; health probes stay unthrottled.
    let governor_conf = std::sync::Arc::new(
        GovernorConfigBuilder::default()
            .per_second(config.rate_limit_per_second.max(1) as u64)
            .burst_size(config.rate_limit_burst.max(1))
            .finish()
            .ok_or_else(|| anyhow::anyhow!("invalid rate-limit config"))?,
    );
    let governor_layer = GovernorLayer {
        config: governor_conf,
    };

    let upload_routes = Router::new()
        .route("/api/v1/upload", post(handlers::upload::upload))
        .layer(governor_layer);

    let app = Router::new()
        .route("/health", get(handlers::health::health))
        .route("/api/v1/health", get(handlers::health::health))
        .route("/metrics", get(handlers::health::metrics))
        .route("/api/v1/status/:email_id", get(handlers::status::status))
        .merge(upload_routes)
        .with_state(state)
        .layer(tower_http::limit::RequestBodyLimitLayer::new(max_body))
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http());

    let bind: SocketAddr = config
        .bind_addr
        .parse()
        .map_err(|e| anyhow::anyhow!("invalid BIND_ADDR '{}': {e}", config.bind_addr))?;

    let listener = tokio::net::TcpListener::bind(bind)
        .await
        .map_err(|e| anyhow::anyhow!("listener bind error: {e}"))?;

    info!(addr = %bind, "deepmail-ingest HTTP server listening");

    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(deepmail_common::shutdown::shutdown_signal())
        .await
        .map_err(|e| anyhow::anyhow!("HTTP server error: {e}"))?;

    info!("deepmail-ingest stopped");
    Ok(())
}
