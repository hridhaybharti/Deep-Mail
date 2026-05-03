//! CRUD for the email_headers table.

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::ParserError;

pub struct HeaderRow {
    pub header_name: String,
    pub header_value: String,
    pub position: i32,
}

/// Bulk-insert email headers in a single transaction.
pub async fn insert_headers_bulk(
    pool: &PgPool,
    email_id: Uuid,
    headers: &[HeaderRow],
) -> Result<(), ParserError> {
    if headers.is_empty() {
        return Ok(());
    }

    let mut tx = pool.begin().await.map_err(ParserError::Database)?;

    for h in headers {
        sqlx::query!(
            r#"
            INSERT INTO email_headers (email_id, header_name, header_value, position)
            VALUES ($1, $2, $3, $4)
            "#,
            email_id,
            h.header_name,
            h.header_value,
            h.position,
        )
        .execute(&mut *tx)
        .await
        .map_err(ParserError::Database)?;
    }

    tx.commit().await.map_err(ParserError::Database)?;
    Ok(())
}
