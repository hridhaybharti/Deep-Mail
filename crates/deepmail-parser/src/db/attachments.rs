//! CRUD for the attachments table.

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::ParserError;

pub struct AttachmentInsert<'a> {
    pub email_id: Uuid,
    pub tenant_id: Uuid,
    pub filename: &'a str,
    pub content_type: &'a str,
    pub content_disposition: Option<&'a str>,
    pub size_bytes: i64,
    pub sha256_hash: &'a str,
    pub md5_hash: &'a str,
    pub entropy: Option<f32>,
    pub is_inline: bool,
    pub s3_bucket: &'a str,
    pub s3_key: &'a str,
    pub encoding: Option<&'a str>,
}

/// Insert one attachment row. Returns the new attachment UUID.
pub async fn insert_attachment(
    pool: &PgPool,
    data: AttachmentInsert<'_>,
) -> Result<Uuid, ParserError> {
    let row = sqlx::query!(
        r#"
        INSERT INTO attachments (
          email_id, tenant_id, filename, content_type, content_disposition,
          size_bytes, sha256_hash, md5_hash, entropy,
          is_inline, s3_bucket, s3_key, encoding
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING id
        "#,
        data.email_id,
        data.tenant_id,
        data.filename,
        data.content_type,
        data.content_disposition,
        data.size_bytes,
        data.sha256_hash,
        data.md5_hash,
        data.entropy,
        data.is_inline,
        data.s3_bucket,
        data.s3_key,
        data.encoding,
    )
    .fetch_one(pool)
    .await
    .map_err(ParserError::Database)?;

    Ok(row.id)
}
