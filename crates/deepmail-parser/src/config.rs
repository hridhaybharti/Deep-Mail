//! Configuration for deepmail-parser.
//! Env prefix: DEEPMAIL_PARSER_

use deepmail_common::config::load_config;

#[derive(Debug, serde::Deserialize, Clone)]
pub struct Config {
    /// PostgreSQL URL for deepmail_parser database.
    pub database_url: String,

    /// PostgreSQL URL for deepmail_ingest database.
    /// Used to update job_progress rows.
    pub ingest_database_url: String,

    /// NATS server URL.
    pub nats_url: String,

    /// S3/MinIO endpoint URL.
    pub s3_endpoint: String,

    /// S3 bucket for reading quarantined emails.
    pub s3_quarantine_bucket: String,

    /// S3 bucket for writing attachment blobs.
    /// Can be the same bucket as quarantine or a separate one.
    pub s3_attachments_bucket: String,

    /// AWS/MinIO access key ID.
    pub s3_access_key_id: String,

    /// AWS/MinIO secret access key.
    pub s3_secret_access_key: String,

    /// S3 region.
    #[serde(default = "Config::default_region")]
    pub s3_region: String,

    /// Force path-style S3 URLs (required for MinIO).
    #[serde(default = "Config::default_force_path_style")]
    pub s3_force_path_style: bool,

    /// Maximum number of NATS messages to process concurrently.
    #[serde(default = "Config::default_concurrency")]
    pub concurrency: usize,

    /// Bind address for the side health-probe server (`/healthz`,`/readyz`).
    #[serde(default = "Config::default_health_addr")]
    pub health_addr: String,

    /// PostgreSQL pool sizing — overridable via env so we don't blow
    /// `max_connections` at high replica counts.
    #[serde(default = "Config::default_db_max")]
    pub db_max_connections: u32,
    #[serde(default = "Config::default_db_min")]
    pub db_min_connections: u32,

    /// When false, skip `sqlx::migrate!` on boot — the deploy is expected
    /// to have run a one-shot migration job first.
    #[serde(default = "Config::default_migrate_on_start")]
    pub migrate_on_start: bool,
}

impl Config {
    pub fn load() -> Result<Self, config::ConfigError> {
        load_config::<Self>("DEEPMAIL_PARSER")
    }
    fn default_region() -> String { "us-east-1".into() }
    fn default_force_path_style() -> bool { true }
    fn default_concurrency() -> usize { 8 }
    fn default_health_addr() -> String { "0.0.0.0:9090".into() }
    fn default_db_max() -> u32 { 20 }
    fn default_db_min() -> u32 { 2 }
    fn default_migrate_on_start() -> bool { true }
}
