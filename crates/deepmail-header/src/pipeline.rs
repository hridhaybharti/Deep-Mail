//! Per-message pipeline.
//!
//! Called once per NATS envelope by the consumer. Reads parsed-email facts
//! from the deepmail_parser DB, runs every check, computes the aggregate
//! verdict (`sender_spoofing_likely` + `overall_risk_score`), runs DNS
//! fallbacks where the headers didn't carry an Authentication-Results
//! result, and persists everything to the deepmail_header DB in a single
//! transaction.

use std::sync::Arc;

use chrono::Utc;
use hickory_resolver::TokioAsyncResolver;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    checks::{
        dkim::run_dkim_check,
        dmarc::run_dmarc_check,
        message_id::run_message_id_check,
        reply_to::run_reply_to_check,
        return_path::run_return_path_check,
        spf::run_spf_check,
        time_anomaly::run_time_anomaly_check,
        types::{email_domain, CheckResult},
        x_mailer::run_x_mailer_check,
        TOTAL_POSSIBLE_WEIGHT,
    },
    db::{
        cleanup,
        header_analysis::{persist_results, HeaderAnalysisInsert, TimeAnomalyInsert},
        parser_reader::{fetch_headers, fetch_hops, fetch_parsed_email},
    },
    dns::{lookup_dmarc_txt, lookup_spf_txt, DnsLookupRecord},
    error::AppError,
};

/// Aggregated outcome for one email — the consumer forwards these fields
/// into the `deepmail.events.results` envelope.
#[derive(Debug, Clone)]
pub struct ProcessOutcome {
    pub analysis_id: Uuid,
    pub overall_risk_score: f32,
    pub sender_spoofing_likely: bool,
}

/// Process a single email by id.
///
/// `header_pool` is the writable deepmail_header DB.
/// `parser_pool` is the read-only deepmail_parser DB.
pub async fn process(
    email_id: Uuid,
    tenant_id_hint: Uuid,
    header_pool: &PgPool,
    parser_pool: &PgPool,
    resolver: &Arc<TokioAsyncResolver>,
) -> Result<ProcessOutcome, AppError> {
    // ── Load parsed-email facts ──────────────────────────────────
    let parsed = fetch_parsed_email(parser_pool, email_id).await?;
    let headers = fetch_headers(parser_pool, email_id).await?;
    let hops = fetch_hops(parser_pool, email_id).await?;

    // Prefer the tenant_id stored on the parsed email; fall back to the
    // envelope hint if the row didn't capture it for some reason.
    let tenant_id = if parsed.tenant_id.is_nil() {
        tenant_id_hint
    } else {
        parsed.tenant_id
    };

    // ── Run every check ──────────────────────────────────────────
    let spf = run_spf_check(&headers);
    let dkim = run_dkim_check(&headers);
    let dmarc = run_dmarc_check(&headers);

    let return_path = run_return_path_check(
        parsed.from_address.as_deref(),
        parsed.return_path.as_deref(),
    );

    let reply_to = run_reply_to_check(
        parsed.from_address.as_deref(),
        parsed.reply_to.as_deref(),
    );

    let message_id = run_message_id_check(
        parsed.message_id.as_deref(),
        parsed.from_address.as_deref(),
    );

    let x_mailer = run_x_mailer_check(parsed.x_mailer.as_deref());

    let time = run_time_anomaly_check(
        parsed.date_header,
        &headers,
        &hops,
        Utc::now(),
    );

    // ── DNS fallbacks ────────────────────────────────────────────
    // Only query DNS when Authentication-Results didn't carry the
    // corresponding result ("none" classifier means we couldn't find one).
    let from_domain = parsed.from_address.as_deref().and_then(email_domain);

    let mut dns_records: Vec<DnsLookupRecord> = Vec::new();
    if let Some(ref domain) = from_domain {
        if spf.result == "none" {
            match lookup_spf_txt(resolver, domain).await {
                Ok(rec) => dns_records.push(rec),
                Err(e) => {
                    // Record failure as a row so we don't silently skip.
                    dns_records.push(DnsLookupRecord {
                        query_name: domain.clone(),
                        query_type: "TXT",
                        response_data: Vec::new(),
                        success: false,
                        error_message: Some(format!("{e}")),
                    });
                    tracing::warn!(error = %e, "SPF DNS lookup failed");
                }
            }
        }
        if dmarc.result == "none" {
            match lookup_dmarc_txt(resolver, domain).await {
                Ok(rec) => dns_records.push(rec),
                Err(e) => {
                    dns_records.push(DnsLookupRecord {
                        query_name: format!("_dmarc.{domain}"),
                        query_type: "TXT",
                        response_data: Vec::new(),
                        success: false,
                        error_message: Some(format!("{e}")),
                    });
                    tracing::warn!(error = %e, "DMARC DNS lookup failed");
                }
            }
        }
    }

    // ── CHECK 9: sender_spoofing_likely ──────────────────────────
    let sender_spoofing_likely = matches!(spf.result.as_str(), "fail" | "softfail")
        || dkim.result == "fail"
        || dmarc.result == "fail"
        || return_path.mismatch
        || reply_to.mismatch;

    // ── Aggregate findings list ──────────────────────────────────
    let mut findings: Vec<CheckResult> = Vec::with_capacity(8);
    findings.push(spf.check.clone());
    findings.push(dkim.check.clone());
    findings.push(dmarc.check.clone());
    findings.push(return_path.check.clone());
    findings.push(reply_to.check.clone());
    findings.push(message_id.check.clone());
    if let Some(c) = x_mailer.check.clone() {
        findings.push(c);
    }
    findings.push(time.check.clone());

    // ── overall_risk_score ───────────────────────────────────────
    let raw_sum: f32 = findings
        .iter()
        .filter(|c| !c.passed)
        .map(|c| c.risk_weight)
        .sum();
    let overall = (raw_sum / TOTAL_POSSIBLE_WEIGHT).clamp(0.0, 1.0);

    // ── Purge any stale data from a previous attempt ─────────────
    cleanup::purge_email_data(header_pool, email_id).await?;

    // ── Persist ──────────────────────────────────────────────────
    let analysis = HeaderAnalysisInsert {
        email_id,
        tenant_id,
        spf_result: Some(spf.result.as_str()),
        spf_domain: spf.domain.as_deref(),
        spf_sender_ip: spf.sender_ip,
        dkim_result: Some(dkim.result.as_str()),
        dkim_domain: dkim.domain.as_deref(),
        dkim_selector: dkim.selector.as_deref(),
        dmarc_result: Some(dmarc.result.as_str()),
        dmarc_policy: dmarc.policy.as_deref(),
        return_path_mismatch: return_path.mismatch,
        reply_to_mismatch: reply_to.mismatch,
        message_id_present: message_id.present,
        message_id_domain_match: message_id.domain_match,
        x_mailer_kit: x_mailer.kit_name.as_deref(),
        sender_spoofing_likely,
        overall_risk_score: overall,
    };

    let time_anomaly = TimeAnomalyInsert {
        email_id,
        date_header_value: time.date_header_value,
        earliest_hop_timestamp: time.earliest_hop_timestamp,
        max_hop_delay_seconds: time.max_hop_delay_seconds,
        future_dated: time.future_dated,
        date_predates_received: time.date_predates_received,
        suspicious_delay: time.suspicious_delay,
        timezone_anomaly: time.timezone_anomaly,
        raw_date_header: time.raw_date_header.as_deref(),
        raw_timezone_offset: time.raw_timezone_offset.as_deref(),
    };

    let analysis_id =
        persist_results(header_pool, analysis, &findings, time_anomaly, &dns_records)
            .await?;

    tracing::info!(
        email_id = %email_id,
        tenant_id = %tenant_id,
        analysis_id = %analysis_id,
        spf = %spf.result,
        dkim = %dkim.result,
        dmarc = %dmarc.result,
        spoof = sender_spoofing_likely,
        risk = overall,
        findings = findings.len(),
        dns_lookups = dns_records.len(),
        "header analysis persisted"
    );

    Ok(ProcessOutcome {
        analysis_id,
        overall_risk_score: overall,
        sender_spoofing_likely,
    })
}
