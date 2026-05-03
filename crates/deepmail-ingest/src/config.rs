//! Service configuration, loaded from process environment.
//!
//! All values are required except those with explicit defaults
//! (`MAX_UPLOAD_SIZE_MB`, `BIND_ADDR`, `SERVICE_NAME`, `S3_REGION`,
//! `S3_FORCE_PATH_STYLE`).

use std::env::{self, VarError};

use thiserror::Error;

/// Default maximum upload size in megabytes.
pub const DEFAULT_MAX_UPLOAD_MB: u64 = 25;

/// Default HTTP bind address.
pub const DEFAULT_BIND_ADDR: &str = "0.0.0.0:8080";

/// Default service name used in log fields and Nats-Msg-Id headers.
pub const DEFAULT_SERVICE_NAME: &str = "deepmail-ingest";

/// Default AWS region (mirrored to MinIO when MinIO is the backend).
pub const DEFAULT_S3_REGION: &str = "us-east-1";

/// NATS subject the ingest service publishes to.
pub const NATS_SUBJECT_INGEST: &str = "deepmail.jobs.ingest";

/// JetStream stream name that owns the `deepmail.>` subject namespace.
pub const NATS_STREAM_NAME: &str = "DEEPMAIL";

/// All pipeline stages that get a `job_progress` row pre-created on upload.
pub const PIPELINE_STAGES: &[&str] = &[
    "parse",
    "header",
    "dkim",
    "geo",
    "ip",
    "intel",
    "ioc",
    "body",
    "sandbox_url",
    "sandbox_file",
    "sandbox_dynamic",
    "hashdb",
    "scoring",
    "ml",
    "graph",
    "report",
];

/// Loaded application configuration.
#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub nats_url: String,
    pub s3_endpoint: String,
    pub s3_bucket: String,
    pub s3_region: String,
    pub s3_access_key: String,
    pub s3_secret_key: String,
    pub s3_force_path_style: bool,
    pub jwt_public_key_pem: String,
    pub max_upload_size_mb: u64,
    pub bind_addr: String,
    pub service_name: String,
    pub db_max_connections: u32,
    pub db_min_connections: u32,
    /// When false, the service skips `sqlx::migrate!` on boot. Ops should
    /// run a one-shot migration job in that case (`cargo run --bin
    /// deepmail-ingest -- --migrate-only` is the dev-friendly equivalent).
    pub migrate_on_start: bool,

    /// Token-bucket rate limit applied to `/api/v1/upload` per client IP.
    /// `replenish_per_second` tokens/sec, with `burst` initial tokens.
    pub rate_limit_per_second: u32,
    /// Burst budget for per-IP rate limiter.
    pub rate_limit_burst: u32,

    /// gRPC address of deepmail-tenant (e.g. `http://localhost:9090`).
    pub tenant_grpc_addr: String,
    /// Redis connection URL for caching tenant membership + rate counters.
    pub redis_url: String,
    /// Maximum uploads per tenant per 60-second window.
    pub rate_limit_tenant_per_minute: u32,

    /// Dev-only: skip the tenant membership gRPC check entirely.
    /// Set to `true` in local dev when deepmail-tenant is not running.
    pub skip_tenant_check: bool,
}

impl Config {
    /// Load the configuration from environment variables.
    pub fn from_env() -> Result<Self, ConfigError> {
        Ok(Self {
            database_url: required("DATABASE_URL")?,
            nats_url: required("NATS_URL")?,
            s3_endpoint: required("S3_ENDPOINT")?,
            s3_bucket: required("S3_BUCKET")?,
            s3_region: optional("S3_REGION", DEFAULT_S3_REGION),
            s3_access_key: required("S3_ACCESS_KEY")?,
            s3_secret_key: required("S3_SECRET_KEY")?,
            s3_force_path_style: optional_bool("S3_FORCE_PATH_STYLE", true),
            jwt_public_key_pem: required("JWT_PUBLIC_KEY_PEM")?,
            max_upload_size_mb: optional_u64("MAX_UPLOAD_SIZE_MB", DEFAULT_MAX_UPLOAD_MB)?,
            bind_addr: optional("BIND_ADDR", DEFAULT_BIND_ADDR),
            service_name: optional("SERVICE_NAME", DEFAULT_SERVICE_NAME),
            db_max_connections: optional_u32("DB_MAX_CONNECTIONS", 20)?,
            db_min_connections: optional_u32("DB_MIN_CONNECTIONS", 2)?,
            migrate_on_start: optional_bool("MIGRATE_ON_START", true),
            rate_limit_per_second: optional_u32("RATE_LIMIT_PER_SECOND", 5)?,
            rate_limit_burst: optional_u32("RATE_LIMIT_BURST", 20)?,
            tenant_grpc_addr: optional("TENANT_GRPC_ADDR", "http://localhost:9090"),
            redis_url: optional("REDIS_URL", "redis://localhost:6379"),
            rate_limit_tenant_per_minute: optional_u32("RATE_LIMIT_TENANT_PER_MINUTE", 60)?,
            skip_tenant_check: optional_bool("SKIP_TENANT_CHECK", false),
        })
    }

    /// Maximum upload size expressed in bytes.
    pub fn max_upload_bytes(&self) -> u64 {
        self.max_upload_size_mb.saturating_mul(1024 * 1024)
    }
}

/// Errors raised while loading configuration from the environment.
#[derive(Error, Debug)]
pub enum ConfigError {
    #[error("required env var '{0}' is missing")]
    Missing(&'static str),

    #[error("env var '{0}' contains non-UTF-8 data")]
    NotUnicode(&'static str),

    #[error("env var '{name}' has invalid value '{value}': {reason}")]
    InvalidValue {
        name: &'static str,
        value: String,
        reason: String,
    },
}

fn required(name: &'static str) -> Result<String, ConfigError> {
    match env::var(name) {
        Ok(v) if !v.is_empty() => Ok(v),
        Ok(_) => Err(ConfigError::Missing(name)),
        Err(VarError::NotPresent) => Err(ConfigError::Missing(name)),
        Err(VarError::NotUnicode(_)) => Err(ConfigError::NotUnicode(name)),
    }
}

fn optional(name: &'static str, default: &str) -> String {
    match env::var(name) {
        Ok(v) if !v.is_empty() => v,
        _ => default.to_string(),
    }
}

fn optional_u32(name: &'static str, default: u32) -> Result<u32, ConfigError> {
    match env::var(name) {
        Ok(v) if !v.is_empty() => v.parse::<u32>().map_err(|e| ConfigError::InvalidValue {
            name,
            value: v,
            reason: e.to_string(),
        }),
        _ => Ok(default),
    }
}

fn optional_u64(name: &'static str, default: u64) -> Result<u64, ConfigError> {
    match env::var(name) {
        Ok(v) if !v.is_empty() => v.parse::<u64>().map_err(|e| ConfigError::InvalidValue {
            name,
            value: v,
            reason: e.to_string(),
        }),
        _ => Ok(default),
    }
}

fn optional_bool(name: &'static str, default: bool) -> bool {
    match env::var(name) {
        Ok(v) => matches!(
            v.to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        ),
        Err(_) => default,
    }
}
