//! CRUD for the `emails` table.

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

/// Fields needed to insert an `emails` row.
pub struct EmailRow<'a> {
    pub tenant_id: Uuid,
    pub uploaded_by: Uuid,
    pub original_filename: &'a str,
    pub quarantine_name: &'a str,
    pub s3_bucket: &'a str,
    pub s3_key: &'a str,
    pub sha256_hash: &'a str,
    pub md5_hash: &'a str,
    pub file_size_bytes: i64,
    pub file_extension: &'a str,
    pub mime_type: &'a str,
    pub magic_bytes_valid: bool,
    pub status: &'a str,
    pub rejection_reason: Option<&'a str>,
}

/// Insert a new email row and return its UUID.
pub async fn insert_email(
    pool: &PgPool,
    row: EmailRow<'_>,
) -> Result<Uuid, AppError> {
    let inserted = sqlx::query!(
        r#"
        INSERT INTO emails (
          tenant_id, uploaded_by, original_filename, quarantine_name,
          s3_bucket, s3_key, sha256_hash, md5_hash, file_size_bytes,
          file_extension, mime_type, magic_bytes_valid, status,
          rejection_reason
        )
        VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8, $9,
          $10, $11, $12, $13,
          $14
        )
        RETURNING id
        "#,
        row.tenant_id,
        row.uploaded_by,
        row.original_filename,
        row.quarantine_name,
        row.s3_bucket,
        row.s3_key,
        row.sha256_hash,
        row.md5_hash,
        row.file_size_bytes,
        row.file_extension,
        row.mime_type,
        row.magic_bytes_valid,
        row.status,
        row.rejection_reason,
    )
    .fetch_one(pool)
    .await
    .map_err(|e| AppError::Internal(format!("insert_email: {e}")))?;

    Ok(inserted.id)
}

/// Update the email's status (and an optional rejection / failure reason).
pub async fn update_email_status(
    pool: &PgPool,
    email_id: Uuid,
    status: &str,
    reason: Option<&str>,
) -> Result<(), AppError> {
    sqlx::query!(
        r#"
        UPDATE emails
        SET status           = $2,
            rejection_reason = $3,
            completed_at     = CASE
                                 WHEN $2 IN ('completed','failed','rejected')
                                 THEN now()
                                 ELSE completed_at
                               END
        WHERE id = $1
        "#,
        email_id,
        status,
        reason,
    )
    .execute(pool)
    .await
    .map_err(|e| AppError::Internal(format!("update_email_status: {e}")))?;

    Ok(())
}

/// Stamp the email with the JetStream sequence number returned at publish time.
pub async fn update_email_nats_id(
    pool: &PgPool,
    email_id: Uuid,
    nats_msg_id: &str,
) -> Result<(), AppError> {
    sqlx::query!(
        r#"
        UPDATE emails
        SET nats_message_id = $2
        WHERE id = $1
        "#,
        email_id,
        nats_msg_id,
    )
    .execute(pool)
    .await
    .map_err(|e| AppError::Internal(format!("update_email_nats_id: {e}")))?;

    Ok(())
}
