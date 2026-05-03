//! deepmail-tenant — Tenant & Organization Service
//!
//! Runs the Razorpay webhook HTTP server on `config.http_addr` and the
//! `TenantService` gRPC server on `config.grpc_addr`.

use std::sync::Arc;

use axum::{routing::post, Router};
use tower_http::trace::TraceLayer;
use tracing::info;

mod config;
mod db;
mod error;
mod grpc;
mod service;
mod webhook;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // ── Tracing ──────────────────────────────────────────────────
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| {
                    "deepmail_tenant=info,deepmail_common=info".into()
                }),
        )
        .with_current_span(true)
        .init();

    info!(service = "deepmail-tenant", "starting");

    // ── Config ───────────────────────────────────────────────────
    let config = config::Config::load()
        .map_err(|e| anyhow::anyhow!("config error: {e}"))?;
    let config = Arc::new(config);

    // ── Database ─────────────────────────────────────────────────
    let pool = deepmail_common::db::create_pool(&config.database_url)
        .await
        .map_err(|e| anyhow::anyhow!("db pool error: {e}"))?;
    let pool = Arc::new(pool);

    // ── Migrations ───────────────────────────────────────────────
    sqlx::migrate!("../../migrations/deepmail-tenant")
        .run(pool.as_ref())
        .await
        .map_err(|e| anyhow::anyhow!("migration error: {e}"))?;
    info!("database migrations applied");

    // ── Webhook HTTP server ───────────────────────────────────────
    let webhook_state = Arc::new(webhook::WebhookState {
        pool: Arc::clone(&pool),
        config: Arc::clone(&config),
    });

    let http_app = Router::new()
        .route(
            "/webhooks/razorpay",
            post(webhook::handle_razorpay_webhook),
        )
        .with_state(webhook_state)
        .layer(TraceLayer::new_for_http());

    let http_addr: std::net::SocketAddr = config
        .http_addr
        .parse()
        .map_err(|e| anyhow::anyhow!("invalid http_addr: {e}"))?;

    info!(addr = %http_addr, "deepmail-tenant HTTP webhook server listening");

    // ── gRPC server ───────────────────────────────────────────────
    {
        use deepmail_common::proto::tenant::tenant_service_server::TenantServiceServer;
        use crate::grpc::TenantGrpcServer;

        let grpc_server = TenantGrpcServer {
            handler: service::TenantServiceHandler {
                pool: Arc::clone(&pool),
                config: Arc::clone(&config),
            },
        };

        let grpc_addr: std::net::SocketAddr = config
            .grpc_addr
            .parse()
            .map_err(|e| anyhow::anyhow!("invalid grpc_addr '{e}'"))?;

        tokio::spawn(async move {
            info!(%grpc_addr, "tenant gRPC server listening");
            if let Err(e) = tonic::transport::Server::builder()
                .add_service(TenantServiceServer::new(grpc_server))
                .serve(grpc_addr)
                .await
            {
                tracing::error!(error = %e, "tenant gRPC server crashed");
            }
        });
    }

    // axum 0.7 server idiom: bind a TcpListener, then `axum::serve(...)`.
    let listener = tokio::net::TcpListener::bind(http_addr)
        .await
        .map_err(|e| anyhow::anyhow!("http listener bind error: {e}"))?;

    axum::serve(listener, http_app.into_make_service())
        .with_graceful_shutdown(deepmail_common::shutdown::shutdown_signal())
        .await
        .map_err(|e| anyhow::anyhow!("http server error: {e}"))?;

    info!("deepmail-tenant stopped");
    Ok(())
}
