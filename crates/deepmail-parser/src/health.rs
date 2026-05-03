//! Tiny side health-probe + metrics server.
//!
//! Exposes:
//!   GET /healthz — always 200 ("alive")
//!   GET /readyz  — 200 if the parser DB pool can `SELECT 1`, 503 otherwise
//!   GET /metrics — Prometheus text-format scrape body
//!
//! Runs as a separate axum server bound to `config.health_addr` so it
//! doesn't block the NATS consumer loop.

use std::{net::SocketAddr, sync::Arc};

use axum::{
    extract::State,
    http::StatusCode,
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use deepmail_common::metrics::install_prometheus_recorder;
use metrics_exporter_prometheus::PrometheusHandle;
use serde::Serialize;
use sqlx::PgPool;
use tokio::sync::oneshot;

#[derive(Clone)]
struct HealthState {
    pool: Arc<PgPool>,
    metrics: Arc<PrometheusHandle>,
}

#[derive(Serialize)]
struct HealthBody {
    status: &'static str,
    service: &'static str,
}

async fn healthz() -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(HealthBody {
            status: "ok",
            service: "deepmail-parser",
        }),
    )
}

async fn readyz(State(s): State<HealthState>) -> impl IntoResponse {
    let ok = sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(s.pool.as_ref())
        .await
        .is_ok();
    if ok {
        (
            StatusCode::OK,
            Json(HealthBody {
                status: "ready",
                service: "deepmail-parser",
            }),
        )
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(HealthBody {
                status: "db unreachable",
                service: "deepmail-parser",
            }),
        )
    }
}

async fn metrics_endpoint(State(s): State<HealthState>) -> impl IntoResponse {
    (
        StatusCode::OK,
        [("content-type", "text/plain; version=0.0.4")],
        s.metrics.render(),
    )
}

/// Spawn the health server. Returns a `JoinHandle` that resolves once the
/// server has shut down, plus a `oneshot::Sender<()>` the caller signals to
/// trigger graceful shutdown.
pub fn spawn(
    bind_addr: String,
    pool: Arc<PgPool>,
) -> (tokio::task::JoinHandle<()>, oneshot::Sender<()>) {
    let (tx, rx) = oneshot::channel::<()>();
    let metrics = install_prometheus_recorder();

    let handle = tokio::spawn(async move {
        let state = HealthState { pool, metrics };
        let app = Router::new()
            .route("/healthz", get(healthz))
            .route("/readyz", get(readyz))
            .route("/metrics", get(metrics_endpoint))
            .with_state(state);

        let addr: SocketAddr = match bind_addr.parse() {
            Ok(a) => a,
            Err(e) => {
                tracing::error!(addr = %bind_addr, error = %e, "invalid health bind addr — health server NOT started");
                return;
            }
        };

        let listener = match tokio::net::TcpListener::bind(addr).await {
            Ok(l) => l,
            Err(e) => {
                tracing::error!(addr = %addr, error = %e, "health listener bind failed — continuing without health server");
                return;
            }
        };

        tracing::info!(addr = %addr, "health/metrics server listening");

        let serve = axum::serve(listener, app.into_make_service())
            .with_graceful_shutdown(async move {
                let _ = rx.await;
            });

        if let Err(e) = serve.await {
            tracing::error!(error = %e, "health server error");
        }
    });

    (handle, tx)
}
