//! Error types for deepmail-ingest.
//!
//! `AppError` is the canonical error returned from every handler and
//! supporting routine. It implements `IntoResponse` so any handler can
//! propagate failures with `?` and have axum render the JSON response.

use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use thiserror::Error;

/// All recoverable errors surfaced by the service.
#[derive(Error, Debug)]
pub enum AppError {
    /// JWT missing, malformed, expired, or signature invalid.
    #[error("unauthorized")]
    Unauthorized,

    /// Caller-provided input rejected (missing field, wrong content-type,
    /// path traversal, etc.). The string is included in the JSON response.
    #[error("bad request: {0}")]
    BadRequest(String),

    /// Caller is authenticated but not a member of the requested tenant.
    #[error("forbidden")]
    Forbidden,

    /// Per-tenant upload quota exhausted for the current time window.
    #[error("rate limited")]
    TenantRateLimited,

    /// Upload exceeded the configured maximum size.
    #[error("file too large")]
    FileTooLarge,

    /// File extension or content sniff did not match an accepted format.
    #[error("unsupported file type")]
    UnsupportedFileType,

    /// One of the validation steps failed; carries the human-readable detail.
    #[error("validation failed: {0}")]
    ValidationFailed(String),

    /// Catch-all for unexpected failures (DB, S3, NATS, JWT decoding, …).
    /// Message is logged at error level but redacted in the response body.
    #[error("internal error: {0}")]
    Internal(String),
}

/// JSON body returned for every error response.
#[derive(Serialize)]
struct ErrorBody {
    error: String,
    code: &'static str,
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, body_message): (StatusCode, &'static str, String) = match &self {
            AppError::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                "UNAUTHORIZED",
                "missing or invalid bearer token".to_string(),
            ),
            AppError::Forbidden => (
                StatusCode::FORBIDDEN,
                "FORBIDDEN",
                "user is not a member of this tenant".to_string(),
            ),
            AppError::TenantRateLimited => (
                StatusCode::TOO_MANY_REQUESTS,
                "TENANT_RATE_LIMITED",
                "upload quota for this tenant has been exceeded".to_string(),
            ),
            AppError::BadRequest(msg) => (
                StatusCode::BAD_REQUEST,
                "BAD_REQUEST",
                msg.clone(),
            ),
            AppError::FileTooLarge => (
                StatusCode::PAYLOAD_TOO_LARGE,
                "FILE_TOO_LARGE",
                "file exceeds maximum upload size".to_string(),
            ),
            AppError::UnsupportedFileType => (
                StatusCode::BAD_REQUEST,
                "UNSUPPORTED_FILE_TYPE",
                "only .eml and .msg files are accepted".to_string(),
            ),
            AppError::ValidationFailed(detail) => (
                StatusCode::BAD_REQUEST,
                "VALIDATION_FAILED",
                detail.clone(),
            ),
            AppError::Internal(msg) => {
                tracing::error!(error = %msg, "internal ingest error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "INTERNAL_ERROR",
                    "internal error".to_string(),
                )
            }
        };

        (
            status,
            Json(ErrorBody {
                error: body_message,
                code,
            }),
        )
            .into_response()
    }
}

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        AppError::Internal(format!("database: {err}"))
    }
}

impl From<serde_json::Error> for AppError {
    fn from(err: serde_json::Error) -> Self {
        AppError::Internal(format!("serde_json: {err}"))
    }
}
