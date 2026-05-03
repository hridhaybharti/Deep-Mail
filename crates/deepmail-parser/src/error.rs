//! Error types for deepmail-parser.

use thiserror::Error;

#[derive(Error, Debug)]
pub enum ParserError {
    #[error("database error: {0}")]
    Database(#[from] sqlx::Error),

    #[error("S3 fetch error: {0}")]
    S3Fetch(String),

    #[error("S3 upload error: {0}")]
    S3Upload(String),

    #[error("NATS error: {0}")]
    Nats(String),

    #[error("email parse error: {0}")]
    ParseFailed(String),

    #[error("malformed NATS envelope: {0}")]
    MalformedEnvelope(String),

    #[error("internal error: {0}")]
    Internal(String),
}

/// Whether an error is recoverable (should NAK for retry) or permanent
/// (should ack and record the error state — no point retrying).
impl ParserError {
    pub fn is_recoverable(&self) -> bool {
        matches!(
            self,
            ParserError::Database(_)
                | ParserError::S3Fetch(_)
                | ParserError::S3Upload(_)
                | ParserError::Nats(_)
                | ParserError::Internal(_)
        )
    }
}
