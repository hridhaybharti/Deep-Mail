//! deepmail-header — Header Forensics Service
//!
//! NATS consumer + tiny side health server. Subscribes to
//! `deepmail.jobs.analysis`, runs SPF / DKIM / DMARC / Return-Path /
//! Reply-To / Message-ID / X-Mailer / time-anomaly checks, persists
//! results to the `deepmail_header` database, and forwards the verdict
//! to `deepmail.events.results`.

use std::sync::Arc;

use deepmail_common::retry::{retry_with_backoff, RetryPolicy};
use sqlx::postgres::PgPoolOptions;
use tracing::info;

mod checks;
mod config;
mod consumer;
mod db;
mod dns;
mod error;
mod health;
mod pipeline;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "deepmail_header=info,hickory_resolver=warn".into()),
        )
        .with_current_span(true)
        .init();

    let config = config::Config::from_env()
        .map_err(|e| anyhow::anyhow!("config error: {e}"))?;
    let config = Arc::new(config);

    info!(service = %config.service_name, "starting");

    // ── Header DB pool (writable) ────────────────────────────────
    let pool = retry_with_backoff(
        "header-db connect",
        RetryPolicy::default(),
        || async {
            PgPoolOptions::new()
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
    .map_err(|e| anyhow::anyhow!("header db pool error: {e}"))?;
    let pool = Arc::new(pool);

    if config.migrate_on_start {
        sqlx::migrate!("../../migrations/deepmail-header")
            .run(pool.as_ref())
            .await
            .map_err(|e| anyhow::anyhow!("header migration error: {e}"))?;
        info!("header database migrations applied");
    } else {
        info!("MIGRATE_ON_START=false — skipping in-process migrations");
    }

    // ── Parser DB pool (read-only) ───────────────────────────────
    let parser_pool = retry_with_backoff(
        "parser-db connect (read-only)",
        RetryPolicy::default(),
        || async {
            PgPoolOptions::new()
                .max_connections(config.parser_db_max_connections)
                .min_connections(config.parser_db_min_connections)
                .acquire_timeout(std::time::Duration::from_secs(30))
                .idle_timeout(Some(std::time::Duration::from_secs(600)))
                .max_lifetime(Some(std::time::Duration::from_secs(1800)))
                .test_before_acquire(true)
                .connect(&config.parser_database_url)
                .await
        },
    )
    .await
    .map_err(|e| anyhow::anyhow!("parser db pool error: {e}"))?;
    let parser_pool = Arc::new(parser_pool);
    info!("parser database pool established (read-only)");

    // ── DNS resolver ─────────────────────────────────────────────
    let resolver = Arc::new(dns::build_resolver());
    info!("DNS resolver initialised");

    // ── NATS client ──────────────────────────────────────────────
    let nats_client = retry_with_backoff(
        "nats connect",
        RetryPolicy::default(),
        || async { async_nats::connect(&config.nats_url).await },
    )
    .await
    .map_err(|e| anyhow::anyhow!("NATS connect error: {e}"))?;
    info!(url = %config.nats_url, "NATS connected");

    // ── Health side-server ───────────────────────────────────────
    let (health_handle, health_shutdown_tx) =
        health::spawn(config.health_addr.clone(), Arc::clone(&pool));

    // ── Consumer loop with graceful shutdown ─────────────────────
    info!("starting header consumer — listening on deepmail.jobs.analysis");
    let consumer_result = consumer::run_consumer(
        Arc::clone(&pool),
        Arc::clone(&parser_pool),
        nats_client,
        Arc::clone(&config),
        Arc::clone(&resolver),
        deepmail_common::shutdown::shutdown_signal(),
    )
    .await;

    // Stop the health side-server.
    let _ = health_shutdown_tx.send(());
    let _ = health_handle.await;

    consumer_result.map_err(|e| anyhow::anyhow!("consumer error: {e}"))?;

    info!("deepmail-header stopped");
    Ok(())
}
