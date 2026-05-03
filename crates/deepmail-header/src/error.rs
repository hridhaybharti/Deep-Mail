//! Error type for deepmail-header.
//!
//! No `IntoResponse` impl — this service has no HTTP server.

use thiserror::Error;

#[derive(Error, Debug)]
pub enum AppError {
    #[error("database error: {0}")]
    Database(String),

    #[error("NATS error: {0}")]
    Nats(String),

    #[error("DNS error: {0}")]
    Dns(String),

    #[error("malformed NATS envelope: {0}")]
    MalformedEnvelope(String),

    #[error("parsed email row not found for email_id {0}")]
    ParsedEmailMissing(uuid::Uuid),

    #[error("internal error: {0}")]
    Internal(String),
}

impl AppError {
    /// Errors that should be NAK'd for retry vs ack'd as permanent failures.
    /// `ParsedEmailMissing` and `MalformedEnvelope` are permanent; everything
    /// else (DB / NATS / DNS / Internal) is recoverable.
    pub fn is_recoverable(&self) -> bool {
        matches!(
            self,
            AppError::Database(_)
                | AppError::Nats(_)
                | AppError::Dns(_)
                | AppError::Internal(_)
        )
    }
}

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        AppError::Database(err.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(err: serde_json::Error) -> Self {
        AppError::Internal(format!("serde_json: {err}"))
    }
}
