//! CRUD for the received_hops table.

use sqlx::PgPool;
use uuid::Uuid;

use crate::{error::ParserError, hops::ReceivedHop};

/// Bulk-insert received hop rows in a single transaction.
pub async fn insert_hops_bulk(
    pool: &PgPool,
    email_id: Uuid,
    hops: &[ReceivedHop],
) -> Result<(), ParserError> {
    if hops.is_empty() {
        return Ok(());
    }

    let mut tx = pool.begin().await.map_err(ParserError::Database)?;

    for hop in hops {
        sqlx::query!(
            r#"
            INSERT INTO received_hops (
              email_id, hop_index, from_host, from_ip,
              by_host, by_ip, with_protocol, timestamp,
              delay_seconds, raw_value
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (email_id, hop_index) DO NOTHING
            "#,
            email_id,
            hop.hop_index,
            hop.from_host.as_deref(),
            hop.from_ip as Option<std::net::IpAddr>,
            hop.by_host.as_deref(),
            hop.by_ip as Option<std::net::IpAddr>,
            hop.with_protocol.as_deref(),
            hop.timestamp,
            hop.delay_seconds,
            &hop.raw_value,
        )
        .execute(&mut *tx)
        .await
        .map_err(ParserError::Database)?;
    }

    tx.commit().await.map_err(ParserError::Database)?;
    Ok(())
}
