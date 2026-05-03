//! Prometheus metrics helpers.
//!
//! Each service installs a global recorder once at startup
//! (`install_prometheus_recorder()`), then emits via the `metrics` facade
//! (`metrics::counter!`, `metrics::histogram!`, etc.). The recorder
//! exposes a `/metrics` text-format endpoint which services serve from
//! their existing health side-server.

use std::sync::Arc;

use metrics_exporter_prometheus::{PrometheusBuilder, PrometheusHandle};

/// Install the global Prometheus recorder. Returns a handle whose
/// `render()` method produces the text-format scrape body.
///
/// Call this exactly once per process, before emitting any metrics.
/// Subsequent calls are no-ops and return the existing handle.
pub fn install_prometheus_recorder() -> Arc<PrometheusHandle> {
    static INIT: std::sync::OnceLock<Arc<PrometheusHandle>> = std::sync::OnceLock::new();
    INIT.get_or_init(|| {
        let handle = PrometheusBuilder::new()
            .install_recorder()
            .unwrap_or_else(|e| {
                tracing::error!(error = %e, "failed to install prometheus recorder — using a fallback");
                // The recorder install only fails if a recorder is already
                // present. Build a fresh handle separately so we still have
                // something to render from. This branch is essentially
                // unreachable in production.
                PrometheusBuilder::new()
                    .build_recorder()
                    .handle()
            });
        Arc::new(handle)
    })
    .clone()
}

/// Standard metric names used across services. Keeping these as constants
/// avoids typos and makes Grafana dashboards stable.
pub mod names {
    /// Counter — incremented per processed pipeline message.
    pub const PIPELINE_MESSAGES: &str = "deepmail_pipeline_messages_total";
    /// Histogram (seconds) — wall-clock time for each pipeline message.
    pub const PIPELINE_DURATION: &str = "deepmail_pipeline_duration_seconds";
    /// Counter — incremented when a message is routed to a DLQ subject.
    pub const DLQ_MESSAGES: &str = "deepmail_dlq_messages_total";
    /// Counter — HTTP request count on the ingest service.
    pub const HTTP_REQUESTS: &str = "deepmail_http_requests_total";
    /// Histogram (seconds) — HTTP request duration on ingest.
    pub const HTTP_DURATION: &str = "deepmail_http_request_duration_seconds";
}
