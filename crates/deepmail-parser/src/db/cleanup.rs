//! Idempotency helper: wipe any prior rows for an `email_id` so a redelivered
//! NATS message can re-run the pipeline without hitting `UNIQUE(email_id)`
//! collisions on `parsed_emails`.
//!
//! S3 attachment objects from a previous run (under
//! `attachments/{tenant_id}/{email_id}/...`) are NOT deleted here — a
//! background sweep job is the safer place to reclaim those, since DB
//! rollback on a partial run would otherwise leave us with no record of
//! what to delete.

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::ParserError;

/// Delete every row for `email_id` across all parser tables, atomically.
///
/// Order matters only if foreign-keys exist; today's schema has none
/// between these tables, so the order here is just "small to big" for
/// faster rollback on partial failure.
pub async fn purge_email_data(pool: &PgPool, email_id: Uuid) -> Result<(), ParserError> {
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| ParserError::Database(sqlx_other(e)))?;

    sqlx::query!("DELETE FROM received_hops WHERE email_id = $1", email_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ParserError::Database(sqlx_other(e)))?;

    sqlx::query!("DELETE FROM email_headers WHERE email_id = $1", email_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ParserError::Database(sqlx_other(e)))?;

    sqlx::query!("DELETE FROM attachments WHERE email_id = $1", email_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ParserError::Database(sqlx_other(e)))?;

    sqlx::query!("DELETE FROM parsed_emails WHERE email_id = $1", email_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ParserError::Database(sqlx_other(e)))?;

    tx.commit()
        .await
        .map_err(|e| ParserError::Database(sqlx_other(e)))?;

    Ok(())
}

/// `ParserError::Database` carries `sqlx::Error` directly via `From`, so wrap
/// the inner error rather than re-stringifying.
fn sqlx_other(e: sqlx::Error) -> sqlx::Error {
    e
}
