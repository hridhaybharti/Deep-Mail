//! Liveness probe + Prometheus metrics endpoint.
//!
//! `/health` returns 200 always. `/metrics` renders the Prometheus
//! text-format scrape body from the global recorder
//! (`deepmail_common::metrics::install_prometheus_recorder`).

use std::sync::Arc;

use axum::{
    extract::State, http::StatusCode, response::IntoResponse, Json,
};
use metrics_exporter_prometheus::PrometheusHandle;
use serde::Serialize;

use crate::handlers::AppState;

#[derive(Serialize)]
struct HealthBody {
    status: &'static str,
    service: &'static str,
}

/// `GET /health` — liveness ping.
pub async fn health() -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(HealthBody {
            status: "ok",
            service: "deepmail-ingest",
        }),
    )
}

/// `GET /metrics` — Prometheus scrape endpoint.
pub async fn metrics(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    (
        StatusCode::OK,
        [("content-type", "text/plain; version=0.0.4")],
        state.metrics.render(),
    )
}

pub use metrics_exporter_prometheus::PrometheusHandle as MetricsHandle;
// Re-export so callers don't need a separate use statement.
#[allow(dead_code)]
fn _force_use(_: PrometheusHandle) {}
