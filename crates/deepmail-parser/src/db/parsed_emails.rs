//! CRUD for the parsed_emails table.

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::ParserError;

/// All fields needed to insert a parsed email row.
pub struct ParsedEmailInsert<'a> {
    pub email_id: Uuid,
    pub tenant_id: Uuid,
    pub subject: Option<&'a str>,
    pub from_address: Option<&'a str>,
    pub from_display_name: Option<&'a str>,
    pub to_addresses: &'a [String],
    pub cc_addresses: &'a [String],
    pub bcc_addresses: &'a [String],
    pub reply_to: Option<&'a str>,
    pub return_path: Option<&'a str>,
    pub message_id: Option<&'a str>,
    pub in_reply_to: Option<&'a str>,
    pub references_header: &'a [String],
    pub date_header: Option<DateTime<Utc>>,
    pub x_mailer: Option<&'a str>,
    pub x_originating_ip: Option<std::net::IpAddr>,
    pub body_plain: Option<&'a str>,
    pub body_html: Option<&'a str>,
    pub body_encoding: Option<&'a str>,
    pub charset: Option<&'a str>,
    pub has_attachments: bool,
    pub attachment_count: i32,
    pub mime_structure: &'a serde_json::Value,
    pub parse_error: Option<&'a str>,
}

/// Insert a parsed email row. Returns the new parsed_email UUID.
pub async fn insert_parsed_email(
    pool: &PgPool,
    data: ParsedEmailInsert<'_>,
) -> Result<Uuid, ParserError> {
    let row = sqlx::query!(
        r#"
        INSERT INTO parsed_emails (
          email_id, tenant_id, subject, from_address, from_display_name,
          to_addresses, cc_addresses, bcc_addresses, reply_to, return_path,
          message_id, in_reply_to, references_header, date_header,
          x_mailer, x_originating_ip, body_plain, body_html, body_encoding,
          charset, has_attachments, attachment_count, mime_structure,
          parse_error
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10,
          $11, $12, $13, $14,
          $15, $16, $17, $18, $19,
          $20, $21, $22, $23,
          $24
        )
        RETURNING id
        "#,
        data.email_id,
        data.tenant_id,
        data.subject,
        data.from_address,
        data.from_display_name,
        data.to_addresses,
        data.cc_addresses,
        data.bcc_addresses,
        data.reply_to,
        data.return_path,
        data.message_id,
        data.in_reply_to,
        data.references_header,
        data.date_header,
        data.x_mailer,
        data.x_originating_ip as Option<std::net::IpAddr>,
        data.body_plain,
        data.body_html,
        data.body_encoding,
        data.charset,
        data.has_attachments,
        data.attachment_count,
        data.mime_structure,
        data.parse_error,
    )
    .fetch_one(pool)
    .await
    .map_err(ParserError::Database)?;

    Ok(row.id)
}
