//! Read-only access to the deepmail_parser DB.
//!
//! Queries here use the runtime `sqlx::query_as` API instead of the
//! compile-time-checked `sqlx::query!` macro — a single `cargo sqlx prepare`
//! against the deepmail_header DB can't reach the parser schema, so we
//! validate at runtime. SQL strings are static literals (no `format!`).

use std::net::IpAddr;

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

/// Public, denormalised representation of a parsed_emails row used by checks.
#[derive(Debug, Clone)]
pub struct ParsedEmailRow {
    pub email_id: Uuid,
    pub tenant_id: Uuid,
    pub subject: Option<String>,
    pub from_address: Option<String>,
    pub from_display_name: Option<String>,
    pub to_addresses: Vec<String>,
    pub reply_to: Option<String>,
    pub return_path: Option<String>,
    pub message_id: Option<String>,
    pub in_reply_to: Option<String>,
    pub date_header: Option<DateTime<Utc>>,
    pub x_mailer: Option<String>,
    pub x_originating_ip: Option<IpAddr>,
}

/// One row of the email_headers table.
#[derive(Debug, Clone)]
pub struct HeaderRow {
    pub header_name: String,
    pub header_value: String,
    pub position: i32,
}

/// One row of the received_hops table (subset of columns the checks need).
#[derive(Debug, Clone)]
pub struct HopRow {
    pub hop_index: i32,
    pub from_host: Option<String>,
    pub from_ip: Option<IpAddr>,
    pub by_host: Option<String>,
    pub by_ip: Option<IpAddr>,
    pub with_protocol: Option<String>,
    pub timestamp: Option<DateTime<Utc>>,
    pub delay_seconds: Option<i32>,
}

#[derive(sqlx::FromRow)]
struct ParsedEmailDbRow {
    email_id: Uuid,
    tenant_id: Uuid,
    subject: Option<String>,
    from_address: Option<String>,
    from_display_name: Option<String>,
    to_addresses: Vec<String>,
    reply_to: Option<String>,
    return_path: Option<String>,
    message_id: Option<String>,
    in_reply_to: Option<String>,
    date_header: Option<DateTime<Utc>>,
    x_mailer: Option<String>,
    x_originating_ip: Option<IpAddr>,
}

#[derive(sqlx::FromRow)]
struct HeaderDbRow {
    header_name: String,
    header_value: String,
    position: i32,
}

#[derive(sqlx::FromRow)]
struct HopDbRow {
    hop_index: i32,
    from_host: Option<String>,
    from_ip: Option<IpAddr>,
    by_host: Option<String>,
    by_ip: Option<IpAddr>,
    with_protocol: Option<String>,
    timestamp: Option<DateTime<Utc>>,
    delay_seconds: Option<i32>,
}

const SELECT_PARSED_EMAIL: &str = r#"
SELECT
  email_id,
  tenant_id,
  subject,
  from_address,
  from_display_name,
  to_addresses,
  reply_to,
  return_path,
  message_id,
  in_reply_to,
  date_header,
  x_mailer,
  x_originating_ip
FROM parsed_emails
WHERE email_id = $1
"#;

const SELECT_HEADERS: &str = r#"
SELECT header_name, header_value, position
FROM email_headers
WHERE email_id = $1
ORDER BY position ASC
"#;

const SELECT_HOPS: &str = r#"
SELECT hop_index, from_host, from_ip, by_host, by_ip,
       with_protocol, timestamp, delay_seconds
FROM received_hops
WHERE email_id = $1
ORDER BY hop_index ASC
"#;

/// Fetch the single parsed_emails row for `email_id`.
pub async fn fetch_parsed_email(
    pool: &PgPool,
    email_id: Uuid,
) -> Result<ParsedEmailRow, AppError> {
    let row: Option<ParsedEmailDbRow> =
        sqlx::query_as::<_, ParsedEmailDbRow>(SELECT_PARSED_EMAIL)
            .bind(email_id)
            .fetch_optional(pool)
            .await
            .map_err(|e| AppError::Database(format!("fetch_parsed_email: {e}")))?;

    let row = row.ok_or(AppError::ParsedEmailMissing(email_id))?;

    Ok(ParsedEmailRow {
        email_id: row.email_id,
        tenant_id: row.tenant_id,
        subject: row.subject,
        from_address: row.from_address,
        from_display_name: row.from_display_name,
        to_addresses: row.to_addresses,
        reply_to: row.reply_to,
        return_path: row.return_path,
        message_id: row.message_id,
        in_reply_to: row.in_reply_to,
        date_header: row.date_header,
        x_mailer: row.x_mailer,
        x_originating_ip: row.x_originating_ip,
    })
}

/// Fetch every header row for `email_id` (ordered by `position`).
pub async fn fetch_headers(
    pool: &PgPool,
    email_id: Uuid,
) -> Result<Vec<HeaderRow>, AppError> {
    let rows: Vec<HeaderDbRow> = sqlx::query_as::<_, HeaderDbRow>(SELECT_HEADERS)
        .bind(email_id)
        .fetch_all(pool)
        .await
        .map_err(|e| AppError::Database(format!("fetch_headers: {e}")))?;

    Ok(rows
        .into_iter()
        .map(|r| HeaderRow {
            header_name: r.header_name,
            header_value: r.header_value,
            position: r.position,
        })
        .collect())
}

/// Fetch every received_hops row for `email_id` (ordered by `hop_index`).
pub async fn fetch_hops(
    pool: &PgPool,
    email_id: Uuid,
) -> Result<Vec<HopRow>, AppError> {
    let rows: Vec<HopDbRow> = sqlx::query_as::<_, HopDbRow>(SELECT_HOPS)
        .bind(email_id)
        .fetch_all(pool)
        .await
        .map_err(|e| AppError::Database(format!("fetch_hops: {e}")))?;

    Ok(rows
        .into_iter()
        .map(|r| HopRow {
            hop_index: r.hop_index,
            from_host: r.from_host,
            from_ip: r.from_ip,
            by_host: r.by_host,
            by_ip: r.by_ip,
            with_protocol: r.with_protocol,
            timestamp: r.timestamp,
            delay_seconds: r.delay_seconds,
        })
        .collect())
}
