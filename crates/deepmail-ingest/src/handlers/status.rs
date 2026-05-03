//! `GET /api/v1/status/{email_id}` — polled by the demo dashboard.
//!
//! Returns the email row + every job_progress stage so the dashboard can
//! render a live pipeline view without speaking SQL.

use std::sync::Arc;

use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

use crate::{error::AppError, handlers::AppState};

#[derive(Serialize)]
struct EmailSummary {
    email_id: Uuid,
    tenant_id: Uuid,
    uploaded_by: Uuid,
    original_filename: String,
    status: String,
    file_size_bytes: i64,
    sha256_hash: String,
    rejection_reason: Option<String>,
    nats_message_id: Option<String>,
    uploaded_at: DateTime<Utc>,
    completed_at: Option<DateTime<Utc>>,
}

#[derive(Serialize)]
struct StageRow {
    stage: String,
    status: String,
    error_message: Option<String>,
    started_at: Option<DateTime<Utc>>,
    completed_at: Option<DateTime<Utc>>,
    duration_ms: Option<i32>,
}

#[derive(Serialize)]
struct ValidationRow {
    step: String,
    passed: bool,
    detail: Option<String>,
    checked_at: DateTime<Utc>,
}

#[derive(Serialize)]
struct StatusResponse {
    email: EmailSummary,
    stages: Vec<StageRow>,
    validations: Vec<ValidationRow>,
}

/// `GET /api/v1/status/{email_id}`
pub async fn status(
    State(state): State<Arc<AppState>>,
    Path(email_id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    let email = sqlx::query!(
        r#"
        SELECT id              AS "email_id!",
               tenant_id       AS "tenant_id!",
               uploaded_by     AS "uploaded_by!",
               original_filename,
               status,
               file_size_bytes,
               sha256_hash,
               rejection_reason,
               nats_message_id,
               uploaded_at,
               completed_at
        FROM emails
        WHERE id = $1
        "#,
        email_id,
    )
    .fetch_optional(state.pool.as_ref())
    .await?;

    let Some(email) = email else {
        return Ok((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "email not found" })),
        )
            .into_response());
    };

    let stages = sqlx::query!(
        r#"
        SELECT stage, status, error_message,
               started_at, completed_at, duration_ms
        FROM job_progress
        WHERE email_id = $1
        ORDER BY array_position(
            ARRAY['parse','header','dkim','geo','ip','intel','ioc','body',
                  'sandbox_url','sandbox_file','sandbox_dynamic','hashdb',
                  'scoring','ml','graph','report'],
            stage)
        "#,
        email_id,
    )
    .fetch_all(state.pool.as_ref())
    .await?;

    let validations = sqlx::query!(
        r#"
        SELECT step, passed, detail, checked_at
        FROM file_validations
        WHERE email_id = $1
        ORDER BY checked_at ASC
        "#,
        email_id,
    )
    .fetch_all(state.pool.as_ref())
    .await?;

    let resp = StatusResponse {
        email: EmailSummary {
            email_id: email.email_id,
            tenant_id: email.tenant_id,
            uploaded_by: email.uploaded_by,
            original_filename: email.original_filename,
            status: email.status,
            file_size_bytes: email.file_size_bytes,
            sha256_hash: email.sha256_hash,
            rejection_reason: email.rejection_reason,
            nats_message_id: email.nats_message_id,
            uploaded_at: email.uploaded_at,
            completed_at: email.completed_at,
        },
        stages: stages
            .into_iter()
            .map(|r| StageRow {
                stage: r.stage,
                status: r.status,
                error_message: r.error_message,
                started_at: r.started_at,
                completed_at: r.completed_at,
                duration_ms: r.duration_ms,
            })
            .collect(),
        validations: validations
            .into_iter()
            .map(|r| ValidationRow {
                step: r.step,
                passed: r.passed,
                detail: r.detail,
                checked_at: r.checked_at,
            })
            .collect(),
    };

    Ok((StatusCode::OK, Json(resp)).into_response())
}
