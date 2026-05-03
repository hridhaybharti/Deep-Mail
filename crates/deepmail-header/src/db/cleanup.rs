//! Idempotent purge of all header-analysis rows for a given email.
//!
//! Called at the top of every pipeline run so that a NAK-redelivery
//! (e.g. crash after INSERT but before ACK) doesn't hit unique violations
//! on re-analysis.  Mirrors deepmail-parser's `purge_email_data`.
//!
//! Uses the runtime `sqlx::query()` form (no bang) rather than the
//! compile-time macro so these simple DELETEs don't need to be registered
//! in the `.sqlx/` offline cache.

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

/// Delete all header analysis rows for `email_id` in a single transaction.
///
/// Deletion order respects FK constraints:
/// `mta_fingerprints` and `header_findings` reference `header_analyses(id)`,
/// so they are deleted before the parent row.
pub async fn purge_email_data(pool: &PgPool, email_id: Uuid) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;

    sqlx::query("DELETE FROM mta_fingerprints WHERE email_id = $1")
        .bind(email_id)
        .execute(&mut *tx)
        .await?;

    sqlx::query("DELETE FROM header_findings WHERE email_id = $1")
        .bind(email_id)
        .execute(&mut *tx)
        .await?;

    sqlx::query("DELETE FROM dns_lookups WHERE email_id = $1")
        .bind(email_id)
        .execute(&mut *tx)
        .await?;

    sqlx::query("DELETE FROM time_anomalies WHERE email_id = $1")
        .bind(email_id)
        .execute(&mut *tx)
        .await?;

    sqlx::query("DELETE FROM header_analyses WHERE email_id = $1")
        .bind(email_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;

    tracing::debug!(%email_id, "purged stale header data before re-analysis");
    Ok(())
}
