//! deepmail-parser — Email Parsing Service
//!
//! NATS consumer only. No HTTP server, no gRPC server.
//! Subscribes to `deepmail.jobs.ingest`, parses emails, publishes
//! to `deepmail.jobs.analysis`.

use std::sync::Arc;

use deepmail_common::retry::{retry_with_backoff, RetryPolicy};
use tracing::info;

mod config;
mod consumer;
mod db;
mod entropy;
mod error;
mod health;
mod hops;
mod pipeline;
mod s3;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // ── Tracing ──────────────────────────────────────────────────
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| {
                    "deepmail_parser=info,deepmail_common=info".into()
                }),
        )
        .with_current_span(true)
        .init();

    info!(service = "deepmail-parser", "starting");

    // ── Config ───────────────────────────────────────────────────
    let config = config::Config::load()
        .map_err(|e| anyhow::anyhow!("config error: {e}"))?;
    let config = Arc::new(config);

    // ── Parser DB ────────────────────────────────────────────────
    let pool = retry_with_backoff(
        "parser-db connect",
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
    .map_err(|e| anyhow::anyhow!("parser db pool error: {e}"))?;
    let pool = Arc::new(pool);

    if config.migrate_on_start {
        sqlx::migrate!("../../migrations/deepmail-parser")
            .run(pool.as_ref())
            .await
            .map_err(|e| anyhow::anyhow!("parser migration error: {e}"))?;
        info!("parser database migrations applied");
    } else {
        info!("DEEPMAIL_PARSER_MIGRATE_ON_START=false — skipping in-process migrations");
    }

    // ── Ingest DB (for job_progress updates) ─────────────────────
    let ingest_pool = retry_with_backoff(
        "ingest-db connect",
        RetryPolicy::default(),
        || async {
            sqlx::postgres::PgPoolOptions::new()
                .max_connections(config.db_max_connections.min(10))
                .min_connections(1)
                .acquire_timeout(std::time::Duration::from_secs(30))
                .idle_timeout(Some(std::time::Duration::from_secs(600)))
                .max_lifetime(Some(std::time::Duration::from_secs(1800)))
                .test_before_acquire(true)
                .connect(&config.ingest_database_url)
                .await
        },
    )
    .await
    .map_err(|e| anyhow::anyhow!("ingest db pool error: {e}"))?;
    let ingest_pool = Arc::new(ingest_pool);

    // ── S3 client ────────────────────────────────────────────────
    let s3 = Arc::new(s3::create_s3_client(&config).await);
    info!(endpoint = %config.s3_endpoint, "S3 client initialized");

    // ── NATS JetStream ───────────────────────────────────────────
    let js = retry_with_backoff(
        "nats connect",
        RetryPolicy::default(),
        || async { deepmail_common::nats::create_jetstream(&config.nats_url).await },
    )
    .await
    .map(Arc::new)
    .map_err(|e| anyhow::anyhow!("NATS connect error: {e}"))?;
    info!(url = %config.nats_url, "NATS JetStream connected");

    // ── Health side-server ───────────────────────────────────────
    // Bind a tiny axum server for /healthz + /readyz so probes work even
    // though this service has no business HTTP endpoint.
    let (health_handle, health_shutdown_tx) = health::spawn(
        config.health_addr.clone(),
        Arc::clone(&pool),
    );

    // ── Start consumer (runs until shutdown) ─────────────────────
    info!("starting parser consumer — listening on deepmail.jobs.ingest");
    let consumer_result = consumer::run_consumer(
        pool,
        ingest_pool,
        s3,
        js,
        config,
        deepmail_common::shutdown::shutdown_signal(),
    )
    .await;

    // Stop the health side-server.
    let _ = health_shutdown_tx.send(());
    let _ = health_handle.await;

    consumer_result.map_err(|e| anyhow::anyhow!("consumer error: {e}"))?;

    info!("deepmail-parser stopped");
    Ok(())
}
