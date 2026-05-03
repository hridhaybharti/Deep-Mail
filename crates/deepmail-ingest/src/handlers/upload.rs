//! POST /api/v1/upload — file upload endpoint.
//!
//! Sequence (per spec):
//!   1. Verify JWT (Authorization: Bearer …)
//!   2. Parse multipart, read the `file` field fully into memory while
//!      enforcing MAX_UPLOAD_SIZE_MB
//!   3. Run the 5-step validation pipeline
//!   4. Compute SHA-256 + MD5 over the bytes
//!   5. Insert email row → validation steps → job_progress stages
//!   6. Upload to S3 (bucket=quarantine), key=quarantine/{tenant_id}/{name}
//!   7. Publish NATS envelope with Nats-Msg-Id={trace_id}
//!   8. Stamp emails.nats_message_id with the JetStream sequence number
//!
//! Failure handling:
//!   - Validation failure: insert email with status='rejected', insert
//!     all steps that ran, return 400 with detail.
//!   - S3 / NATS failure after the email row exists: update email to
//!     status='failed', return 500.

use std::{collections::HashMap, sync::Arc};

use axum::{
    body::Bytes,
    extract::{Multipart, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use md5::{Digest as Md5DigestTrait, Md5};
use redis::AsyncCommands;
use serde::Serialize;
use sha2::Sha256;
use uuid::Uuid;

use deepmail_common::metrics::names as metric_names;

use crate::{
    auth::extract_claims,
    db,
    error::AppError,
    handlers::AppState,
    nats::{build_ingest_envelope, publish_ingest_event},
    s3::{quarantine_key, upload_quarantine},
    scanner::{scan_bytes, ScanOutcome},
    validation::{run_validation_pipeline, step_name, ValidationFailure},
};

#[derive(Serialize)]
struct UploadResponse {
    email_id: String,
    status: &'static str,
    trace_id: String,
}

/// `POST /api/v1/upload`
pub async fn upload(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    multipart: Multipart,
) -> Result<impl IntoResponse, AppError> {
    let started = std::time::Instant::now();
    metrics::counter!(metric_names::HTTP_REQUESTS,
        "service" => "ingest", "endpoint" => "upload").increment(1);

    // ── Step 1: JWT ──────────────────────────────────────────────
    let claims = extract_claims(&headers, &state.jwt_decoding_key)?;
    let tenant_id = claims.tenant_id;
    let user_id = claims.user_id();

    // ── Step 1b: tenant membership ───────────────────────────────
    if !state.config.skip_tenant_check {
        let is_member = state
            .tenant_client
            .validate_member(tenant_id, user_id)
            .await?;
        if !is_member {
            tracing::warn!(tenant_id = %tenant_id, user_id = %user_id, "upload rejected: not a tenant member");
            return Err(AppError::Forbidden);
        }
    }

    // ── Step 1c: per-tenant rate limit ───────────────────────────
    check_tenant_rate_limit(&state, tenant_id).await?;

    // ── Step 2: read multipart ───────────────────────────────────
    let (original_filename, file_bytes) =
        read_file_field(multipart, state.config.max_upload_bytes()).await?;

    let trace_id = Uuid::new_v4();

    tracing::info!(
        trace_id = %trace_id,
        tenant_id = %tenant_id,
        user_id = %user_id,
        filename = %original_filename,
        size = file_bytes.len(),
        "received upload"
    );

    // ── Step 2b: AV scan ─────────────────────────────────────────
    if let ScanOutcome::Infected { signature } = scan_bytes(&file_bytes) {
        tracing::warn!(
            tenant_id = %tenant_id,
            user_id = %user_id,
            filename = %original_filename,
            %signature,
            "malware detected — rejecting upload"
        );
        return reject_malware(&state, tenant_id, user_id, &original_filename, &signature).await;
    }

    // ── Step 3: validation ───────────────────────────────────────
    let validation = match run_validation_pipeline(
        &file_bytes,
        &original_filename,
        state.config.max_upload_bytes(),
    ) {
        Ok(v) => v,
        Err(failure) => {
            return reject_upload(&state, tenant_id, user_id, &original_filename, failure)
                .await;
        }
    };

    // ── Step 4: hashes (CPU-bound; off the runtime thread) ──────
    let hash_input = file_bytes.clone();
    let (sha256_hex, md5_hex) = tokio::task::spawn_blocking(move || {
        let sha = hex::encode(Sha256::digest(&hash_input));
        let md = hex::encode(Md5::digest(&hash_input));
        (sha, md)
    })
    .await
    .map_err(|e| AppError::Internal(format!("hash join: {e}")))?;

    // ── Quarantine name + S3 key ─────────────────────────────────
    let quarantine_name = format!("{}.{}", Uuid::new_v4(), validation.extension);
    let s3_key = quarantine_key(tenant_id, &quarantine_name);

    // ── Step 5a: insert email ────────────────────────────────────
    let email_id = db::emails::insert_email(
        &state.pool,
        db::emails::EmailRow {
            tenant_id,
            uploaded_by: user_id,
            original_filename: &original_filename,
            quarantine_name: &quarantine_name,
            s3_bucket: &state.config.s3_bucket,
            s3_key: &s3_key,
            sha256_hash: &sha256_hex,
            md5_hash: &md5_hex,
            file_size_bytes: file_bytes.len() as i64,
            file_extension: &validation.extension,
            mime_type: &validation.mime_type,
            magic_bytes_valid: validation.magic_bytes_valid,
            status: "queued",
            rejection_reason: None,
        },
    )
    .await?;

    // ── Step 5b: insert validations ──────────────────────────────
    db::validations::insert_validation_steps(&state.pool, email_id, &validation.steps)
        .await?;

    // ── Step 5c: insert job_progress stages ──────────────────────
    db::job_progress::create_pipeline_stages(&state.pool, email_id, tenant_id).await?;

    // ── Step 6: S3 upload ────────────────────────────────────────
    let mut metadata: HashMap<String, String> = HashMap::new();
    metadata.insert("original_filename".to_string(), original_filename.clone());
    metadata.insert("tenant_id".to_string(), tenant_id.to_string());
    metadata.insert("uploaded_by".to_string(), user_id.to_string());
    metadata.insert("sha256".to_string(), sha256_hex.clone());

    if let Err(err) = upload_quarantine(
        &state.s3_client,
        &state.config.s3_bucket,
        &s3_key,
        file_bytes.to_vec(),
        metadata,
    )
    .await
    {
        // Best-effort flag the email as failed; surface the original error.
        let _ = db::emails::update_email_status(
            &state.pool,
            email_id,
            "failed",
            Some("S3 upload failed"),
        )
        .await;
        return Err(err);
    }

    // ── Step 7: publish NATS ─────────────────────────────────────
    let envelope = build_ingest_envelope(
        trace_id,
        email_id,
        tenant_id,
        user_id,
        &state.config.s3_bucket,
        &s3_key,
        &sha256_hex,
        &quarantine_name,
        &original_filename,
        file_bytes.len() as i64,
    );

    let nats_seq = match publish_ingest_event(&state.jetstream, &envelope).await {
        Ok(seq) => seq,
        Err(err) => {
            let _ = db::emails::update_email_status(
                &state.pool,
                email_id,
                "failed",
                Some("NATS publish failed"),
            )
            .await;
            return Err(err);
        }
    };

    // ── Step 8: stamp NATS sequence on the email ─────────────────
    db::emails::update_email_nats_id(&state.pool, email_id, &nats_seq).await?;

    tracing::info!(
        trace_id = %trace_id,
        email_id = %email_id,
        nats_seq = %nats_seq,
        s3_key = %s3_key,
        "upload accepted and queued"
    );

    metrics::histogram!(metric_names::HTTP_DURATION,
        "service" => "ingest", "endpoint" => "upload")
        .record(started.elapsed().as_secs_f64());

    Ok((
        StatusCode::ACCEPTED,
        Json(UploadResponse {
            email_id: email_id.to_string(),
            status: "queued",
            trace_id: trace_id.to_string(),
        }),
    )
        .into_response())
}

/// Read the multipart `file` field while enforcing the size cap.
async fn read_file_field(
    mut multipart: Multipart,
    max_bytes: u64,
) -> Result<(String, Bytes), AppError> {
    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("multipart parse error: {e}")))?
    {
        if field.name() != Some("file") {
            // Skip non-`file` fields silently
            continue;
        }

        let original_filename = field
            .file_name()
            .ok_or_else(|| AppError::BadRequest("multipart 'file' field missing filename".into()))?
            .to_string();

        // Stream chunks into a Vec, rejecting as soon as we exceed max_bytes.
        let mut buf: Vec<u8> = Vec::new();
        let max_bytes_usize = usize::try_from(max_bytes).unwrap_or(usize::MAX);

        loop {
            let chunk = field
                .chunk()
                .await
                .map_err(|e| AppError::BadRequest(format!("multipart chunk error: {e}")))?;
            match chunk {
                Some(c) => {
                    if buf.len().saturating_add(c.len()) > max_bytes_usize {
                        return Err(AppError::FileTooLarge);
                    }
                    buf.extend_from_slice(&c);
                }
                None => break,
            }
        }

        return Ok((original_filename, Bytes::from(buf)));
    }

    Err(AppError::BadRequest(
        "missing required multipart field 'file'".into(),
    ))
}

/// Persist a rejected upload: insert email row with `status='rejected'`,
/// then write all the validation steps that ran.
async fn reject_upload(
    state: &Arc<AppState>,
    tenant_id: Uuid,
    user_id: Uuid,
    original_filename: &str,
    failure: ValidationFailure,
) -> Result<axum::response::Response, AppError> {
    // We don't have a real S3 key for rejected files — record empty placeholders
    // alongside the rejection reason, mirroring the pattern used by parsed/clean
    // rows for the other empty fields.
    let placeholder = "";
    let extension = parse_extension_for_reject(original_filename);
    let mime_type = "application/octet-stream";

    // Build a unique quarantine_name (the column has a UNIQUE constraint)
    // even though we're not actually quarantining the file.
    let quarantine_name = format!("rejected-{}.{}", Uuid::new_v4(), extension);

    let email_id = db::emails::insert_email(
        &state.pool,
        db::emails::EmailRow {
            tenant_id,
            uploaded_by: user_id,
            original_filename,
            quarantine_name: &quarantine_name,
            s3_bucket: &state.config.s3_bucket,
            s3_key: placeholder,
            sha256_hash: placeholder,
            md5_hash: placeholder,
            file_size_bytes: 0,
            file_extension: &extension,
            mime_type,
            magic_bytes_valid: false,
            status: "rejected",
            rejection_reason: Some(&failure.detail),
        },
    )
    .await?;

    db::validations::insert_validation_steps(&state.pool, email_id, &failure.steps)
        .await?;

    let response_body = RejectedBody {
        email_id: email_id.to_string(),
        status: "rejected",
        failed_step: failure.failed_step,
        detail: failure.detail.clone(),
        steps: failure
            .steps
            .iter()
            .map(|s| StepBody {
                step: s.step,
                passed: s.passed,
                detail: s.detail.clone(),
            })
            .collect(),
    };

    let status = match failure.failed_step {
        step_name::SIZE => StatusCode::PAYLOAD_TOO_LARGE,
        step_name::EXTENSION | step_name::MIME_TYPE => StatusCode::BAD_REQUEST,
        _ => StatusCode::BAD_REQUEST,
    };

    Ok((status, Json(response_body)).into_response())
}

/// Best-effort extension extraction for the rejected-row insert. Falls back to
/// "unknown" so we never block on insertion just because the filename has
/// no extension at all.
fn parse_extension_for_reject(filename: &str) -> String {
    match filename.rfind('.') {
        Some(dot) if dot + 1 < filename.len() => {
            let raw = &filename[dot + 1..];
            let cleaned: String = raw
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .take(8)
                .collect();
            if cleaned.is_empty() {
                "unknown".to_string()
            } else {
                cleaned.to_ascii_lowercase()
            }
        }
        _ => "unknown".to_string(),
    }
}

/// Persist a malware-detected rejection and return 422 Unprocessable Entity.
async fn reject_malware(
    state: &Arc<AppState>,
    tenant_id: Uuid,
    user_id: Uuid,
    original_filename: &str,
    signature: &str,
) -> Result<axum::response::Response, AppError> {
    let extension = parse_extension_for_reject(original_filename);
    let quarantine_name = format!("malware-{}.{}", Uuid::new_v4(), extension);
    let rejection_reason = format!("malware: {signature}");

    let email_id = db::emails::insert_email(
        &state.pool,
        db::emails::EmailRow {
            tenant_id,
            uploaded_by: user_id,
            original_filename,
            quarantine_name: &quarantine_name,
            s3_bucket: &state.config.s3_bucket,
            s3_key: "",
            sha256_hash: "",
            md5_hash: "",
            file_size_bytes: 0,
            file_extension: &extension,
            mime_type: "application/octet-stream",
            magic_bytes_valid: false,
            status: "rejected",
            rejection_reason: Some(&rejection_reason),
        },
    )
    .await?;

    Ok((
        StatusCode::UNPROCESSABLE_ENTITY,
        Json(RejectedBody {
            email_id: email_id.to_string(),
            status: "rejected",
            failed_step: "scan",
            detail: rejection_reason,
            steps: vec![StepBody {
                step: "scan",
                passed: false,
                detail: Some(format!("signature: {signature}")),
            }],
        }),
    )
        .into_response())
}

/// Fixed 60-second sliding-window rate limiter keyed per tenant.
///
/// Uses Redis INCR + EXPIRE: the first INCR in a window sets the counter to 1
/// and the subsequent EXPIRE pins the TTL.  On cache failure we fail open (allow
/// the request) so a Redis outage doesn't become a service outage.
async fn check_tenant_rate_limit(state: &Arc<AppState>, tenant_id: Uuid) -> Result<(), AppError> {
    let window = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        / 60;
    let key = format!("deepmail:rate:tenant:{}:{}", tenant_id, window);
    let limit = state.config.rate_limit_tenant_per_minute as i64;

    let mut conn = state.redis.clone();
    let count: Result<i64, _> = conn.incr(&key, 1_i64).await;
    match count {
        Ok(1) => {
            // First request in this window — set the expiry.
            let _: Result<(), _> = conn.expire(&key, 61_i64).await;
        }
        Ok(n) if n > limit => {
            tracing::warn!(tenant_id = %tenant_id, count = n, limit, "tenant rate limit exceeded");
            return Err(AppError::TenantRateLimited);
        }
        Err(e) => {
            // Redis error — fail open to avoid cascading outages.
            tracing::error!(error = %e, "redis rate-limit check failed; allowing request");
        }
        Ok(_) => {}
    }
    Ok(())
}

#[derive(Serialize)]
struct RejectedBody {
    email_id: String,
    status: &'static str,
    failed_step: &'static str,
    detail: String,
    steps: Vec<StepBody>,
}

#[derive(Serialize)]
struct StepBody {
    step: &'static str,
    passed: bool,
    detail: Option<String>,
}

