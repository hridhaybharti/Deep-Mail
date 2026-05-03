//! HTTP handlers for the ingest service.

pub mod health;
pub mod status;
pub mod upload;

use std::sync::Arc;

use jsonwebtoken::DecodingKey;
use metrics_exporter_prometheus::PrometheusHandle;
use redis::aio::ConnectionManager;
use sqlx::PgPool;

use crate::config::Config;
use crate::tenant::TenantClient;

/// Shared application state injected into every handler via `State`.
pub struct AppState {
    pub pool: Arc<PgPool>,
    pub config: Arc<Config>,
    pub s3_client: Arc<aws_sdk_s3::Client>,
    pub jetstream: Arc<async_nats::jetstream::Context>,
    pub jwt_decoding_key: Arc<DecodingKey>,
    pub metrics: Arc<PrometheusHandle>,
    /// Tenant membership validation client (gRPC + Redis cache).
    pub tenant_client: Arc<TenantClient>,
    /// Redis connection for per-tenant rate limiting.
    pub redis: ConnectionManager,
}
