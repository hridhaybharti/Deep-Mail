//! NATS JetStream helpers and the standard message envelope used by every
//! DeepMail service.
//!
//! All inter-service async work flows over JetStream. Subjects are namespaced
//! under `deepmail.*` and split into job streams (consumed by workers) and
//! event streams (broadcast for fan-out).
//!
//! ## Canonical envelope: `JobEnvelope`
//!
//! Every message published on `deepmail.*` is a JSON-encoded `JobEnvelope`.
//! Every field except the routing core (`trace_id` / `email_id` / `tenant_id` /
//! `published_at`) is optional and `#[serde(default)]`-friendly so each stage
//! fills only what's relevant for its hop. This avoids the historical
//! impedance mismatch where ingest published a flat shape and parser consumed
//! a nested-`payload` shape — a single struct now describes every hop end to
//! end.
//!
//! The legacy nested `NatsEnvelope` is kept for backward compatibility but is
//! deprecated; new code should reach for `JobEnvelope`.

use std::time::Duration;

use async_nats::{
    header::{HeaderMap, HeaderName},
    jetstream::{
        self,
        stream::{Config as StreamConfig, RetentionPolicy, StorageType},
    },
};
use bytes::Bytes;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::DeepMailError;

/// All NATS JetStream subject constants.
pub mod subjects {
    /// New raw email uploaded; parser consumes from here.
    pub const JOBS_INGEST: &str = "deepmail.jobs.ingest";
    /// Parser pipeline input alias (legacy).
    pub const JOBS_PARSE: &str = "deepmail.jobs.parse";
    /// Analyzer pipeline input: parsed email ready for the threat fan-out.
    pub const JOBS_ANALYSIS: &str = "deepmail.jobs.analysis";
    /// Per-analyzer result events (consumed by scoring + graph + report).
    pub const EVENTS_RESULTS: &str = "deepmail.events.results";
    /// High-severity alerts (consumed by notify).
    pub const EVENTS_ALERTS: &str = "deepmail.events.alerts";
    /// Billing / metering events (consumed by billing).
    pub const EVENTS_BILLING: &str = "deepmail.events.billing";
    /// Sandbox lifecycle events (queued / running / completed).
    pub const EVENTS_SANDBOX: &str = "deepmail.events.sandbox";
    /// Dead-letter prefix; per-service DLQ subjects are `deepmail.dlq.{service}`.
    pub const DLQ_PREFIX: &str = "deepmail.dlq.";

    /// DLQ subject for a given service short name (e.g., "parser", "header").
    pub fn dlq(service: &str) -> String {
        format!("{DLQ_PREFIX}{service}")
    }
}

/// Stream name owning the `deepmail.>` subject namespace.
pub const STREAM_NAME: &str = "DEEPMAIL";

/// The canonical JSON envelope every DeepMail service exchanges over NATS.
///
/// Routing core (always present): `trace_id`, `email_id`, `tenant_id`,
/// `published_at`. Every other field is `#[serde(default)]` so a stage that
/// doesn't yet know about a field can serialise without it and a downstream
/// stage that doesn't need a field can ignore it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobEnvelope {
    /// Distributed-trace correlation ID. Set once per pipeline (by ingest)
    /// and propagated unchanged downstream.
    pub trace_id: Uuid,

    /// The email being processed.
    pub email_id: Uuid,

    /// The tenant the email belongs to.
    pub tenant_id: Uuid,

    /// The user who uploaded the email (set by ingest).
    #[serde(default)]
    pub user_id: Option<Uuid>,

    /// Wall-clock timestamp this hop was emitted.
    pub published_at: chrono::DateTime<chrono::Utc>,

    // ── Stored bytes (set by ingest, propagated downstream) ──────
    /// S3 bucket holding the quarantined file.
    #[serde(default)]
    pub s3_bucket: Option<String>,
    /// S3 object key for the quarantined file.
    #[serde(default)]
    pub s3_key: Option<String>,
    /// SHA-256 hex digest of the raw file bytes.
    #[serde(default)]
    pub sha256: Option<String>,
    /// Sanitised filename used when storing in quarantine.
    #[serde(default)]
    pub quarantine_name: Option<String>,
    /// Original filename as supplied by the uploader.
    #[serde(default)]
    pub original_filename: Option<String>,
    /// Raw file size in bytes.
    #[serde(default)]
    pub file_size_bytes: Option<i64>,

    // ── Parser-stage extras ──────────────────────────────────────
    /// Primary key of the `parsed_emails` row created by the parser.
    #[serde(default)]
    pub parsed_email_id: Option<Uuid>,
    /// IDs of attachment rows extracted by the parser.
    #[serde(default)]
    pub attachment_ids: Option<Vec<Uuid>>,
    /// Number of `Received:` hops parsed from the email.
    #[serde(default)]
    pub hop_count: Option<usize>,

    // ── Header / scoring stage extras ────────────────────────────
    /// Primary key of the `header_analyses` row created by the header service.
    #[serde(default)]
    pub analysis_id: Option<Uuid>,
    /// Aggregate risk score (0.0–100.0) from the header service.
    #[serde(default)]
    pub overall_risk_score: Option<f32>,
    /// True when the header service judged sender spoofing likely.
    #[serde(default)]
    pub sender_spoofing_likely: Option<bool>,

    /// Catch-all for stage-specific data that doesn't justify a top-level
    /// field. Empty by default. Use sparingly — prefer adding a typed,
    /// optional field above.
    #[serde(default)]
    pub extra: serde_json::Value,
}

impl JobEnvelope {
    /// Build a fresh envelope from ingest. All optional fields default to None.
    pub fn new(trace_id: Uuid, email_id: Uuid, tenant_id: Uuid) -> Self {
        Self {
            trace_id,
            email_id,
            tenant_id,
            user_id: None,
            published_at: chrono::Utc::now(),
            s3_bucket: None,
            s3_key: None,
            sha256: None,
            quarantine_name: None,
            original_filename: None,
            file_size_bytes: None,
            parsed_email_id: None,
            attachment_ids: None,
            hop_count: None,
            analysis_id: None,
            overall_risk_score: None,
            sender_spoofing_likely: None,
            extra: serde_json::Value::Null,
        }
    }

    /// Forward this envelope to the next hop, refreshing `published_at`.
    /// `trace_id`, `email_id`, `tenant_id`, and `user_id` are preserved.
    pub fn forward(&self) -> Self {
        let mut next = self.clone();
        next.published_at = chrono::Utc::now();
        next
    }

    /// Serialise this envelope to JSON bytes for NATS publishing.
    pub fn to_bytes(&self) -> Result<Bytes, DeepMailError> {
        let v = serde_json::to_vec(self)?;
        Ok(Bytes::from(v))
    }

    /// Deserialise from raw NATS payload bytes.
    /// Falls back to [`NatsEnvelope`] if the flat shape fails.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, DeepMailError> {
        // Try the canonical flat shape first.
        if let Ok(env) = serde_json::from_slice::<Self>(bytes) {
            return Ok(env);
        }
        // Fall back to the legacy nested envelope where these fields lived
        // inside a `payload` object. This keeps the platform working while
        // older publishers are migrated.
        let legacy: NatsEnvelope = serde_json::from_slice(bytes)?;
        Ok(Self::from_legacy(legacy))
    }

    /// Build a `JobEnvelope` from the legacy nested `NatsEnvelope`.
    pub fn from_legacy(legacy: NatsEnvelope) -> Self {
        // Pluck commonly-used keys from the nested payload.
        let p = &legacy.payload;
        let trace_id = Uuid::parse_str(&legacy.trace_id).unwrap_or_else(|_| Uuid::new_v4());

        let s3_bucket = p.get("s3_bucket").and_then(|v| v.as_str()).map(String::from);
        let s3_key = p.get("s3_key").and_then(|v| v.as_str()).map(String::from);
        let sha256 = p.get("sha256").and_then(|v| v.as_str()).map(String::from);
        let quarantine_name = p
            .get("quarantine_name")
            .and_then(|v| v.as_str())
            .map(String::from);
        let original_filename = p
            .get("original_filename")
            .and_then(|v| v.as_str())
            .map(String::from);
        let file_size_bytes = p.get("file_size_bytes").and_then(|v| v.as_i64());
        let parsed_email_id = p
            .get("parsed_email_id")
            .and_then(|v| v.as_str())
            .and_then(|s| Uuid::parse_str(s).ok());
        let attachment_ids = p
            .get("attachment_ids")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str())
                    .filter_map(|s| Uuid::parse_str(s).ok())
                    .collect::<Vec<Uuid>>()
            });
        let hop_count = p
            .get("hop_count")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize);

        Self {
            trace_id,
            email_id: legacy.email_id,
            tenant_id: legacy.tenant_id,
            user_id: Some(legacy.user_id),
            published_at: legacy.created_at,
            s3_bucket,
            s3_key,
            sha256,
            quarantine_name,
            original_filename,
            file_size_bytes,
            parsed_email_id,
            attachment_ids,
            hop_count,
            analysis_id: None,
            overall_risk_score: None,
            sender_spoofing_likely: None,
            extra: serde_json::Value::Null,
        }
    }
}

/// **Deprecated** — use [`JobEnvelope`] instead. Retained so older publishers
/// can still be deserialised by [`JobEnvelope::from_bytes`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NatsEnvelope {
    /// The email being processed.
    pub email_id: Uuid,
    /// The tenant the email belongs to.
    pub tenant_id: Uuid,
    /// The user who uploaded the email.
    pub user_id: Uuid,
    /// Distributed-trace correlation ID (string form).
    pub trace_id: String,
    /// Wall-clock timestamp this envelope was created.
    pub created_at: chrono::DateTime<chrono::Utc>,
    /// Stage-specific payload (untyped JSON object).
    pub payload: serde_json::Value,
}

impl NatsEnvelope {
    /// Build a new legacy envelope.
    pub fn new(
        email_id: Uuid,
        tenant_id: Uuid,
        user_id: Uuid,
        trace_id: impl Into<String>,
        payload: serde_json::Value,
    ) -> Self {
        Self {
            email_id,
            tenant_id,
            user_id,
            trace_id: trace_id.into(),
            created_at: chrono::Utc::now(),
            payload,
        }
    }

    /// Serialise to JSON bytes.
    pub fn to_bytes(&self) -> Result<Bytes, DeepMailError> {
        let v = serde_json::to_vec(self)?;
        Ok(Bytes::from(v))
    }

    /// Deserialise from raw bytes.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, DeepMailError> {
        let env = serde_json::from_slice::<Self>(bytes)?;
        Ok(env)
    }
}

/// Connect to NATS and return a JetStream context. Does NOT create the stream.
pub async fn create_jetstream(
    nats_url: &str,
) -> Result<jetstream::Context, DeepMailError> {
    let client = async_nats::connect(nats_url).await?;
    let js = jetstream::new(client);
    tracing::info!(url = nats_url, "jetstream context created");
    Ok(js)
}

/// The canonical stream config every service uses for the `DEEPMAIL` stream.
///
/// Production-leaning defaults:
/// - retention = limits-based (allows multiple consumers, no work-queue lock)
/// - storage   = file (durable across NATS restarts)
/// - max_age   = 7 days
/// - max_bytes = 10 GiB
/// - replicas  = 1 (callers can override for HA)
pub fn default_stream_config() -> StreamConfig {
    StreamConfig {
        name: STREAM_NAME.to_string(),
        subjects: vec!["deepmail.>".to_string()],
        retention: RetentionPolicy::Limits,
        storage: StorageType::File,
        max_age: Duration::from_secs(7 * 24 * 60 * 60),
        max_bytes: 10 * 1024 * 1024 * 1024,
        num_replicas: 1,
        duplicate_window: Duration::from_secs(120),
        ..Default::default()
    }
}

/// Idempotently create the `DEEPMAIL` stream with [`default_stream_config`].
pub async fn ensure_stream(
    js: &jetstream::Context,
) -> Result<jetstream::stream::Stream, DeepMailError> {
    js.get_or_create_stream(default_stream_config())
        .await
        .map_err(|e| DeepMailError::JetStream(format!("get/create stream: {e}")))
}

/// Publish the canonical [`JobEnvelope`] with `Nats-Msg-Id` set to the
/// trace_id (gives JetStream's deduplication window a stable handle).
pub async fn publish_job(
    js: &jetstream::Context,
    subject: &str,
    envelope: &JobEnvelope,
) -> Result<jetstream::publish::PublishAck, DeepMailError> {
    let payload = envelope.to_bytes()?;
    let mut headers = HeaderMap::new();
    let name: HeaderName = "Nats-Msg-Id"
        .parse()
        .map_err(|e| DeepMailError::Internal(format!("Nats-Msg-Id header parse: {e}")))?;
    headers.insert(name, envelope.trace_id.to_string().as_str());

    let ack_future = js
        .publish_with_headers(subject.to_string(), headers, payload)
        .await?;
    let ack = ack_future.await?;
    Ok(ack)
}

/// **Deprecated** — kept for older callers that still build a [`NatsEnvelope`].
#[deprecated(note = "use JobEnvelope + publish_job instead")]
pub async fn publish_envelope(
    js: &jetstream::Context,
    subject: &str,
    envelope: &NatsEnvelope,
) -> Result<jetstream::publish::PublishAck, DeepMailError> {
    let payload = envelope.to_bytes()?;
    let ack_future = js.publish(subject.to_string(), payload).await?;
    let ack = ack_future.await?;
    Ok(ack)
}

/// JSON wrapper persisted on the DLQ subject. Includes the original
/// envelope plus the reason it ended up here.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DlqMessage {
    /// The original envelope that could not be processed.
    pub original: JobEnvelope,
    /// Wall-clock time the final failure occurred.
    pub failed_at: chrono::DateTime<chrono::Utc>,
    /// Short label identifying the service that gave up (e.g. `"parser"`).
    pub failed_service: String,
    /// Human-readable reason for the final failure.
    pub failure_reason: String,
    /// Number of delivery attempts made before giving up.
    pub delivery_count: i64,
}

/// Publish a DLQ entry for a job that exhausted its redelivery budget.
///
/// `service_short_name` becomes the trailing path component of the
/// `deepmail.dlq.<service>` subject (e.g., "parser", "header").
pub async fn publish_dlq(
    js: &jetstream::Context,
    service_short_name: &str,
    envelope: &JobEnvelope,
    failure_reason: impl Into<String>,
    delivery_count: i64,
) -> Result<jetstream::publish::PublishAck, DeepMailError> {
    let dlq = DlqMessage {
        original: envelope.clone(),
        failed_at: chrono::Utc::now(),
        failed_service: service_short_name.to_string(),
        failure_reason: failure_reason.into(),
        delivery_count,
    };

    let payload: Bytes = serde_json::to_vec(&dlq)
        .map(Bytes::from)
        .map_err(|e| DeepMailError::Serialization(format!("dlq encode: {e}")))?;

    let subject = subjects::dlq(service_short_name);
    let mut headers = async_nats::header::HeaderMap::new();
    let name: async_nats::header::HeaderName = "Nats-Msg-Id"
        .parse()
        .map_err(|e| DeepMailError::Internal(format!("Nats-Msg-Id parse: {e}")))?;
    // Re-use the trace_id so DLQ entries are deduplicated by JetStream's window.
    headers.insert(name, envelope.trace_id.to_string().as_str());

    let ack = js
        .publish_with_headers(subject, headers, payload)
        .await?
        .await?;
    Ok(ack)
}
