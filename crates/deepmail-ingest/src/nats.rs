//! NATS JetStream publish helpers.
//!
//! The envelope shape lives in `deepmail-common::nats::JobEnvelope` so every
//! service speaks the same wire format. This file is now a thin shim that
//! (a) connects to NATS and ensures the canonical stream exists, and
//! (b) provides a typed builder for the upload-stage envelope.

use async_nats::jetstream::{self, Context as JsContext};
use chrono::Utc;
use uuid::Uuid;

use deepmail_common::nats::{ensure_stream, publish_job, JobEnvelope};

use crate::{config::Config, error::AppError};

/// Connect to NATS, return a JetStream context, and ensure the canonical
/// `DEEPMAIL` stream exists with production-leaning retention/storage limits.
pub async fn create_jetstream(config: &Config) -> Result<JsContext, AppError> {
    let client = async_nats::connect(&config.nats_url)
        .await
        .map_err(|e| AppError::Internal(format!("NATS connect: {e}")))?;

    let js = jetstream::new(client);

    ensure_stream(&js)
        .await
        .map_err(|e| AppError::Internal(format!("NATS ensure_stream: {e}")))?;

    Ok(js)
}

/// Build the canonical [`JobEnvelope`] for an accepted upload.
#[allow(clippy::too_many_arguments)]
pub fn build_ingest_envelope(
    trace_id: Uuid,
    email_id: Uuid,
    tenant_id: Uuid,
    user_id: Uuid,
    s3_bucket: &str,
    s3_key: &str,
    sha256: &str,
    quarantine_name: &str,
    original_filename: &str,
    file_size_bytes: i64,
) -> JobEnvelope {
    let mut env = JobEnvelope::new(trace_id, email_id, tenant_id);
    env.user_id = Some(user_id);
    env.published_at = Utc::now();
    env.s3_bucket = Some(s3_bucket.to_string());
    env.s3_key = Some(s3_key.to_string());
    env.sha256 = Some(sha256.to_string());
    env.quarantine_name = Some(quarantine_name.to_string());
    env.original_filename = Some(original_filename.to_string());
    env.file_size_bytes = Some(file_size_bytes);
    env
}

/// Publish the upload envelope to `deepmail.jobs.ingest`. Returns the
/// JetStream sequence number as `String` (suitable for `emails.nats_message_id`).
pub async fn publish_ingest_event(
    js: &JsContext,
    envelope: &JobEnvelope,
) -> Result<String, AppError> {
    let ack = publish_job(
        js,
        deepmail_common::nats::subjects::JOBS_INGEST,
        envelope,
    )
    .await
    .map_err(|e| AppError::Internal(format!("NATS publish: {e}")))?;

    Ok(ack.sequence.to_string())
}
