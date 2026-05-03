//! Core email parsing pipeline.
//!
//! Called once per NATS message. Fetches the email from S3, parses it,
//! persists all structured data, uploads attachments, and returns the
//! data needed to publish the analysis job.

use std::sync::Arc;

use md5::Digest as _;
use sha2::Digest as _;
use uuid::Uuid;

use crate::{
    config::Config,
    db,
    entropy::shannon_entropy,
    error::ParserError,
    hops::parse_received_headers,
    s3::{fetch_email_bytes, upload_attachment},
};

pub struct PipelineOutput {
    pub parsed_email_id: Uuid,
    pub attachment_ids: Vec<Uuid>,
    pub hop_count: usize,
}

/// Run the full parsing pipeline for one email.
#[allow(clippy::too_many_arguments)]
pub async fn run_pipeline(
    pool: &Arc<sqlx::PgPool>,
    s3: &Arc<aws_sdk_s3::Client>,
    config: &Arc<Config>,
    email_id: Uuid,
    tenant_id: Uuid,
    s3_bucket: &str,
    s3_key: &str,
) -> Result<PipelineOutput, ParserError> {
    // ── Idempotency: wipe any prior rows for this email_id so a
    //    re-delivered NATS message can re-run the pipeline cleanly. ─
    db::cleanup::purge_email_data(pool, email_id).await?;

    // ── Fetch raw email bytes from S3 ─────────────────────────────
    let raw_bytes = fetch_email_bytes(s3, s3_bucket, s3_key).await?;

    // ── Parse with mail-parser ────────────────────────────────────
    let message = mail_parser::MessageParser::default()
        .parse(&raw_bytes)
        .ok_or_else(|| {
            ParserError::ParseFailed("mail-parser returned None".into())
        })?;

    // ── Extract headers (all, in original order) ─────────────────
    //
    // We slice each header's raw text out of the original bytes so the
    // database row preserves the on-the-wire value (especially important
    // for `Received:` headers, where mail-parser's structured form would
    // otherwise lose information).
    let mut header_rows: Vec<db::headers::HeaderRow> = Vec::new();
    let mut received_raw: Vec<String> = Vec::new();
    let mut x_mailer: Option<String> = None;
    let mut x_originating_ip: Option<std::net::IpAddr> = None;
    let mut return_path: Option<String> = None;
    let mut in_reply_to: Option<String> = None;

    for (pos, header) in message.headers().iter().enumerate() {
        let name = header.name.as_str().to_lowercase();

        let value_text = if header.offset_end > header.offset_start
            && header.offset_end <= raw_bytes.len()
        {
            std::str::from_utf8(&raw_bytes[header.offset_start..header.offset_end])
                .unwrap_or("")
                .trim()
                .to_string()
        } else {
            header_value_to_string(&header.value)
        };

        match name.as_str() {
            "received" => received_raw.push(value_text.clone()),
            "x-mailer" if x_mailer.is_none() && !value_text.is_empty() => {
                x_mailer = Some(value_text.clone());
            }
            "x-originating-ip" if x_originating_ip.is_none() => {
                let cleaned = value_text
                    .trim()
                    .trim_start_matches('[')
                    .trim_end_matches(']')
                    .trim();
                x_originating_ip = cleaned.parse::<std::net::IpAddr>().ok();
            }
            "return-path" if return_path.is_none() && !value_text.is_empty() => {
                let cleaned = value_text
                    .trim()
                    .trim_start_matches('<')
                    .trim_end_matches('>')
                    .trim()
                    .to_string();
                if !cleaned.is_empty() {
                    return_path = Some(cleaned);
                }
            }
            "in-reply-to" if in_reply_to.is_none() && !value_text.is_empty() => {
                in_reply_to = Some(value_text.clone());
            }
            _ => {}
        }

        header_rows.push(db::headers::HeaderRow {
            header_name: name,
            header_value: value_text,
            position: pos as i32,
        });
    }

    // ── Parse Received: hops ──────────────────────────────────────
    let hops = parse_received_headers(&received_raw);
    let hop_count = hops.len();

    // ── Extract body ──────────────────────────────────────────────
    let body_plain = message.body_text(0).map(|s| s.into_owned());
    let body_html = message.body_html(0).map(|s| s.into_owned());

    // ── Address fields ────────────────────────────────────────────
    let from_address = message
        .from()
        .and_then(|al| al.first())
        .and_then(|addr| addr.address.as_ref())
        .map(|s| s.to_string());

    let from_display_name = message
        .from()
        .and_then(|al| al.first())
        .and_then(|addr| addr.name.as_ref())
        .map(|s| s.to_string());

    let to_addresses = extract_address_list(message.to());
    let cc_addresses = extract_address_list(message.cc());
    let bcc_addresses = extract_address_list(message.bcc());

    let reply_to = message
        .reply_to()
        .and_then(|al| al.first())
        .and_then(|addr| addr.address.as_ref())
        .map(|s| s.to_string());

    let message_id = message.message_id().map(|s| s.to_string());

    let date_header = message.date().and_then(|d| {
        chrono::DateTime::from_timestamp(d.to_timestamp(), 0)
    });

    let subject = message.subject().map(|s| s.to_string());

    // ── MIME structure ────────────────────────────────────────────
    let mime_structure = serde_json::json!({
        "content_type": message.content_type().map(|ct| {
            let subtype = ct.c_subtype.as_deref().unwrap_or("");
            if subtype.is_empty() {
                ct.c_type.to_string()
            } else {
                format!("{}/{}", ct.c_type, subtype)
            }
        }),
        "part_count": message.attachment_count(),
    });

    // ── Process attachments ───────────────────────────────────────
    let mut attachment_ids: Vec<Uuid> = Vec::new();
    for i in 0..message.attachment_count() {
        let Some(attachment) = message.attachment(i) else {
            continue;
        };

        // mail-parser 0.9: `MessagePart::contents()` returns `&[u8]` directly.
        let raw_data: Vec<u8> = attachment.contents().to_vec();

        if raw_data.is_empty() {
            continue;
        }

        let filename = attachment
            .attachment_name()
            .unwrap_or("attachment")
            .to_string();

        let content_type = attachment
            .content_type()
            .map(|ct| {
                let subtype = ct.c_subtype.as_deref().unwrap_or("octet-stream");
                format!("{}/{}", ct.c_type, subtype)
            })
            .unwrap_or_else(|| "application/octet-stream".to_string());

        let content_disposition = attachment
            .content_disposition()
            .map(|cd| cd.c_type.to_string());

        let is_inline = content_disposition.as_deref() == Some("inline");

        let size_bytes = raw_data.len() as i64;

        // Compute hashes and entropy off the runtime (CPU-bound).
        let raw_data_clone = raw_data.clone();
        let (sha256, md5_hash, entropy) =
            tokio::task::spawn_blocking(move || {
                let sha256 = hex::encode(sha2::Sha256::digest(&raw_data_clone));
                let md5 = hex::encode(md5::Md5::digest(&raw_data_clone));
                let entropy = shannon_entropy(&raw_data_clone) as f32;
                (sha256, md5, entropy)
            })
            .await
            .map_err(|e| ParserError::Internal(e.to_string()))?;

        let attachment_uuid = Uuid::new_v4();

        // Upload to S3
        let s3_attachment_key = upload_attachment(
            s3,
            &config.s3_attachments_bucket,
            tenant_id,
            email_id,
            attachment_uuid,
            &filename,
            &content_type,
            raw_data,
        )
        .await?;

        // Insert DB row
        let attachment_id = db::attachments::insert_attachment(
            pool,
            db::attachments::AttachmentInsert {
                email_id,
                tenant_id,
                filename: &filename,
                content_type: &content_type,
                content_disposition: content_disposition.as_deref(),
                size_bytes,
                sha256_hash: &sha256,
                md5_hash: &md5_hash,
                entropy: Some(entropy),
                is_inline,
                s3_bucket: &config.s3_attachments_bucket,
                s3_key: &s3_attachment_key,
                encoding: None,
            },
        )
        .await?;

        attachment_ids.push(attachment_id);
    }

    // ── Persist parsed_emails row ─────────────────────────────────
    let references_header: Vec<String> = Vec::new();

    let parsed_email_id = db::parsed_emails::insert_parsed_email(
        pool,
        db::parsed_emails::ParsedEmailInsert {
            email_id,
            tenant_id,
            subject: subject.as_deref(),
            from_address: from_address.as_deref(),
            from_display_name: from_display_name.as_deref(),
            to_addresses: &to_addresses,
            cc_addresses: &cc_addresses,
            bcc_addresses: &bcc_addresses,
            reply_to: reply_to.as_deref(),
            return_path: return_path.as_deref(),
            message_id: message_id.as_deref(),
            in_reply_to: in_reply_to.as_deref(),
            references_header: &references_header,
            date_header,
            x_mailer: x_mailer.as_deref(),
            x_originating_ip,
            body_plain: body_plain.as_deref(),
            body_html: body_html.as_deref(),
            body_encoding: None,
            charset: None,
            has_attachments: !attachment_ids.is_empty(),
            attachment_count: attachment_ids.len() as i32,
            mime_structure: &mime_structure,
            parse_error: None,
        },
    )
    .await?;

    // ── Persist headers ───────────────────────────────────────────
    db::headers::insert_headers_bulk(pool, email_id, &header_rows).await?;

    // ── Persist hops ──────────────────────────────────────────────
    db::hops::insert_hops_bulk(pool, email_id, &hops).await?;

    Ok(PipelineOutput {
        parsed_email_id,
        attachment_ids,
        hop_count,
    })
}

/// Convert a mail-parser HeaderValue to a String (fallback when raw bytes
/// aren't available).
fn header_value_to_string(value: &mail_parser::HeaderValue) -> String {
    match value {
        mail_parser::HeaderValue::Text(t) => t.to_string(),
        mail_parser::HeaderValue::TextList(tl) => tl
            .iter()
            .map(|c| c.as_ref())
            .collect::<Vec<&str>>()
            .join(", "),
        mail_parser::HeaderValue::DateTime(d) => {
            chrono::DateTime::from_timestamp(d.to_timestamp(), 0)
                .map(|dt| dt.to_rfc2822())
                .unwrap_or_default()
        }
        _ => String::new(),
    }
}

/// Extract a flat list of email addresses from an Address.
fn extract_address_list(addr: Option<&mail_parser::Address>) -> Vec<String> {
    match addr {
        Some(a) => a
            .iter()
            .filter_map(|addr| addr.address.as_ref())
            .map(|s| s.to_string())
            .collect(),
        None => Vec::new(),
    }
}
