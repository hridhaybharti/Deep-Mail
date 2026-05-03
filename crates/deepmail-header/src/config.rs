//! Service configuration, loaded from process environment.
//!
//! Required env vars:
//!   DATABASE_URL          — PostgreSQL URL for the deepmail_header DB
//!   PARSER_DATABASE_URL   — read-only PostgreSQL URL for deepmail_parser
//!   NATS_URL              — NATS URL (e.g., nats://localhost:4222)
//!
//! Optional env vars:
//!   BIND_ADDR             — observability bind address (default 0.0.0.0:0,
//!                           reserved for a future health endpoint)
//!   SERVICE_NAME          — display name in logs (default deepmail-header)
//!   NATS_DELIVER_SUBJECT  — push consumer deliver subject
//!                           (default _INBOX.deepmail.header)
//!   NATS_DURABLE_NAME     — durable consumer name (default header-consumer)

use std::env;

/// All pipeline configuration values.
#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub parser_database_url: String,
    pub nats_url: String,
    pub bind_addr: String,
    pub service_name: String,
    pub nats_deliver_subject: String,
    pub nats_durable_name: String,
    pub health_addr: String,
    pub db_max_connections: u32,
    pub db_min_connections: u32,
    pub parser_db_max_connections: u32,
    pub parser_db_min_connections: u32,
    pub migrate_on_start: bool,
}

/// JetStream subject this service subscribes to.
pub const NATS_SUBJECT_ANALYSIS: &str = "deepmail.jobs.analysis";

/// JetStream subject this service publishes to.
pub const NATS_SUBJECT_RESULTS: &str = "deepmail.events.results";

/// JetStream stream name owning the deepmail.> subject space.
pub const NATS_STREAM_NAME: &str = "DEEPMAIL";

/// Default deliver subject for the push consumer.
///
/// MUST NOT fall inside `deepmail.>` — the JetStream stream `DEEPMAIL`
/// owns that prefix, and a deliver subject in the same namespace would
/// be re-ingested by the stream and form a delivery cycle (NATS rejects
/// the consumer with `deliver subject forms a cycle`). The `_INBOX.*`
/// prefix is the canonical NATS reply/inbox namespace and is excluded
/// from every stream by convention, so it's the safe choice.
pub const DEFAULT_DELIVER_SUBJECT: &str = "_INBOX.deepmail.header";

/// Default durable consumer name.
pub const DEFAULT_DURABLE_NAME: &str = "header-consumer";

impl Config {
    /// Load every field from the environment. Returns the first missing /
    /// empty required variable as `Err(String)`.
    pub fn from_env() -> Result<Self, String> {
        Ok(Self {
            database_url: required("DATABASE_URL")?,
            parser_database_url: required("PARSER_DATABASE_URL")?,
            nats_url: required("NATS_URL")?,
            bind_addr: optional("BIND_ADDR", "0.0.0.0:0"),
            service_name: optional("SERVICE_NAME", "deepmail-header"),
            nats_deliver_subject: optional(
                "NATS_DELIVER_SUBJECT",
                DEFAULT_DELIVER_SUBJECT,
            ),
            nats_durable_name: optional(
                "NATS_DURABLE_NAME",
                DEFAULT_DURABLE_NAME,
            ),
            health_addr: optional("HEALTH_ADDR", "0.0.0.0:9091"),
            db_max_connections: optional_u32("DB_MAX_CONNECTIONS", 20)?,
            db_min_connections: optional_u32("DB_MIN_CONNECTIONS", 2)?,
            parser_db_max_connections: optional_u32("PARSER_DB_MAX_CONNECTIONS", 10)?,
            parser_db_min_connections: optional_u32("PARSER_DB_MIN_CONNECTIONS", 1)?,
            migrate_on_start: optional_bool("MIGRATE_ON_START", true),
        })
    }
}

fn optional_bool(name: &str, default: bool) -> bool {
    match env::var(name) {
        Ok(v) => matches!(
            v.to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        ),
        Err(_) => default,
    }
}

fn optional_u32(name: &'static str, default: u32) -> Result<u32, String> {
    match env::var(name) {
        Ok(v) if !v.is_empty() => v
            .parse::<u32>()
            .map_err(|e| format!("env '{name}' is not a u32: {e}")),
        _ => Ok(default),
    }
}

fn required(name: &'static str) -> Result<String, String> {
    match env::var(name) {
        Ok(v) if !v.is_empty() => Ok(v),
        Ok(_) => Err(format!("required env var '{name}' is empty")),
        Err(env::VarError::NotPresent) => {
            Err(format!("required env var '{name}' is missing"))
        }
        Err(env::VarError::NotUnicode(_)) => {
            Err(format!("env var '{name}' contains non-UTF-8 data"))
        }
    }
}

fn optional(name: &str, default: &str) -> String {
    match env::var(name) {
        Ok(v) if !v.is_empty() => v,
        _ => default.to_string(),
    }
}
