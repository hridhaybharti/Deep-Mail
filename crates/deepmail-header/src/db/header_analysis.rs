//! Writes to the deepmail_header DB.
//!
//! Every query in this file uses the compile-time-checked `sqlx::query!`
//! macro, validated against the deepmail_header DB at `cargo sqlx prepare`
//! time.
//!
//! `persist_results` is the orchestrator the pipeline calls — it deletes
//! any prior rows for the email (so retries are idempotent) and inserts
//! the new analysis, findings, time anomaly, and DNS lookup records all
//! in a single transaction.

use std::net::IpAddr;

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{checks::types::CheckResult, dns::DnsLookupRecord, error::AppError};

/// All fields needed to insert a `header_analyses` row.
pub struct HeaderAnalysisInsert<'a> {
    pub email_id: Uuid,
    pub tenant_id: Uuid,
    pub spf_result: Option<&'a str>,
    pub spf_domain: Option<&'a str>,
    pub spf_sender_ip: Option<IpAddr>,
    pub dkim_result: Option<&'a str>,
    pub dkim_domain: Option<&'a str>,
    pub dkim_selector: Option<&'a str>,
    pub dmarc_result: Option<&'a str>,
    pub dmarc_policy: Option<&'a str>,
    pub return_path_mismatch: bool,
    pub reply_to_mismatch: bool,
    pub message_id_present: bool,
    pub message_id_domain_match: bool,
    pub x_mailer_kit: Option<&'a str>,
    pub sender_spoofing_likely: bool,
    pub overall_risk_score: f32,
}

/// All fields needed to insert a `time_anomalies` row.
pub struct TimeAnomalyInsert<'a> {
    pub email_id: Uuid,
    pub date_header_value: Option<DateTime<Utc>>,
    pub earliest_hop_timestamp: Option<DateTime<Utc>>,
    pub max_hop_delay_seconds: Option<i32>,
    pub future_dated: bool,
    pub date_predates_received: bool,
    pub suspicious_delay: bool,
    pub timezone_anomaly: bool,
    pub raw_date_header: Option<&'a str>,
    pub raw_timezone_offset: Option<&'a str>,
}

/// Insert a single header_analyses row. Returns the new UUID.
///
/// Standalone helper exported per spec; `persist_results` does not use it
/// (the orchestrator inlines the same INSERT inside its transaction).
pub async fn insert_header_analysis(
    pool: &PgPool,
    row: HeaderAnalysisInsert<'_>,
) -> Result<Uuid, AppError> {
    let inserted = sqlx::query!(
        r#"
        INSERT INTO header_analyses (
          email_id, tenant_id,
          spf_result, spf_domain, spf_sender_ip,
          dkim_result, dkim_domain, dkim_selector,
          dmarc_result, dmarc_policy,
          return_path_mismatch, reply_to_mismatch,
          message_id_present, message_id_domain_match,
          x_mailer_kit, sender_spoofing_likely, overall_risk_score
        )
        VALUES (
          $1, $2,
          $3, $4, $5,
          $6, $7, $8,
          $9, $10,
          $11, $12,
          $13, $14,
          $15, $16, $17
        )
        RETURNING id
        "#,
        row.email_id,
        row.tenant_id,
        row.spf_result,
        row.spf_domain,
        row.spf_sender_ip as Option<IpAddr>,
        row.dkim_result,
        row.dkim_domain,
        row.dkim_selector,
        row.dmarc_result,
        row.dmarc_policy,
        row.return_path_mismatch,
        row.reply_to_mismatch,
        row.message_id_present,
        row.message_id_domain_match,
        row.x_mailer_kit,
        row.sender_spoofing_likely,
        row.overall_risk_score,
    )
    .fetch_one(pool)
    .await
    .map_err(|e| AppError::Database(format!("insert_header_analysis: {e}")))?;

    Ok(inserted.id)
}

/// Bulk insert findings. Spec-compliant single statement via `UNNEST`.
pub async fn insert_header_findings(
    pool: &PgPool,
    analysis_id: Uuid,
    email_id: Uuid,
    checks: &[CheckResult],
) -> Result<(), AppError> {
    if checks.is_empty() {
        return Ok(());
    }

    let names: Vec<String> = checks.iter().map(|c| c.check_name.to_string()).collect();
    let severities: Vec<String> =
        checks.iter().map(|c| c.severity.to_string()).collect();
    let passed: Vec<bool> = checks.iter().map(|c| c.passed).collect();
    let evidence: Vec<String> = checks.iter().map(|c| c.evidence.clone()).collect();
    let raw_values: Vec<Option<String>> =
        checks.iter().map(|c| c.raw_value.clone()).collect();
    let weights: Vec<f32> = checks.iter().map(|c| c.risk_weight).collect();

    sqlx::query!(
        r#"
        INSERT INTO header_findings
          (analysis_id, email_id, check_name, severity, passed,
           evidence, raw_value, risk_weight)
        SELECT $1, $2, name, severity, passed, evidence, raw_value, weight
        FROM UNNEST(
            $3::TEXT[],
            $4::TEXT[],
            $5::BOOL[],
            $6::TEXT[],
            $7::TEXT[],
            $8::REAL[]
        ) AS t(name, severity, passed, evidence, raw_value, weight)
        "#,
        analysis_id,
        email_id,
        &names,
        &severities,
        &passed,
        &evidence,
        &raw_values as &[Option<String>],
        &weights,
    )
    .execute(pool)
    .await
    .map_err(|e| AppError::Database(format!("insert_header_findings: {e}")))?;

    Ok(())
}

/// Insert (or upsert) the single time_anomalies row for an email.
pub async fn insert_time_anomaly(
    pool: &PgPool,
    row: TimeAnomalyInsert<'_>,
) -> Result<(), AppError> {
    sqlx::query!(
        r#"
        INSERT INTO time_anomalies (
          email_id, date_header_value, earliest_hop_timestamp,
          max_hop_delay_seconds, future_dated, date_predates_received,
          suspicious_delay, timezone_anomaly,
          raw_date_header, raw_timezone_offset
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (email_id) DO UPDATE SET
          date_header_value      = EXCLUDED.date_header_value,
          earliest_hop_timestamp = EXCLUDED.earliest_hop_timestamp,
          max_hop_delay_seconds  = EXCLUDED.max_hop_delay_seconds,
          future_dated           = EXCLUDED.future_dated,
          date_predates_received = EXCLUDED.date_predates_received,
          suspicious_delay       = EXCLUDED.suspicious_delay,
          timezone_anomaly       = EXCLUDED.timezone_anomaly,
          raw_date_header        = EXCLUDED.raw_date_header,
          raw_timezone_offset    = EXCLUDED.raw_timezone_offset
        "#,
        row.email_id,
        row.date_header_value,
        row.earliest_hop_timestamp,
        row.max_hop_delay_seconds,
        row.future_dated,
        row.date_predates_received,
        row.suspicious_delay,
        row.timezone_anomaly,
        row.raw_date_header,
        row.raw_timezone_offset,
    )
    .execute(pool)
    .await
    .map_err(|e| AppError::Database(format!("insert_time_anomaly: {e}")))?;

    Ok(())
}

/// Insert dns_lookup rows. Empty slice is a no-op (per spec: don't fake).
///
/// Postgres has no neat single-statement bulk insert for `TEXT[][]`, so each
/// row is its own INSERT. With at most a couple of lookups per email this
/// is functionally equivalent to a bulk insert.
pub async fn insert_dns_lookups(
    pool: &PgPool,
    email_id: Uuid,
    lookups: &[DnsLookupRecord],
) -> Result<(), AppError> {
    if lookups.is_empty() {
        return Ok(());
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|e| AppError::Database(format!("insert_dns_lookups begin: {e}")))?;

    for lookup in lookups {
        sqlx::query!(
            r#"
            INSERT INTO dns_lookups
              (email_id, query_name, query_type, response_data, success, error_message)
            VALUES ($1, $2, $3, $4, $5, $6)
            "#,
            email_id,
            lookup.query_name,
            lookup.query_type,
            &lookup.response_data,
            lookup.success,
            lookup.error_message,
        )
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::Database(format!("insert_dns_lookups row: {e}")))?;
    }

    tx.commit()
        .await
        .map_err(|e| AppError::Database(format!("insert_dns_lookups commit: {e}")))?;

    Ok(())
}

/// Atomic orchestrator: delete any prior rows for `email_id`, insert the
/// fresh analysis + findings + time anomaly + dns lookups in one tx.
/// Returns the new `header_analyses.id`.
pub async fn persist_results(
    pool: &PgPool,
    analysis: HeaderAnalysisInsert<'_>,
    findings: &[CheckResult],
    time_anomaly: TimeAnomalyInsert<'_>,
    dns_lookups: &[DnsLookupRecord],
) -> Result<Uuid, AppError> {
    let email_id = analysis.email_id;

    let mut tx = pool
        .begin()
        .await
        .map_err(|e| AppError::Database(format!("persist_results begin: {e}")))?;

    // Delete prior rows for idempotency. header_findings are removed via FK
    // ON DELETE CASCADE when header_analyses goes away.
    sqlx::query!("DELETE FROM dns_lookups WHERE email_id = $1", email_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::Database(format!("delete dns_lookups: {e}")))?;

    sqlx::query!("DELETE FROM time_anomalies WHERE email_id = $1", email_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::Database(format!("delete time_anomalies: {e}")))?;

    sqlx::query!("DELETE FROM header_analyses WHERE email_id = $1", email_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::Database(format!("delete header_analyses: {e}")))?;

    // ── INSERT header_analyses ───────────────────────────────────
    let analysis_id = sqlx::query!(
        r#"
        INSERT INTO header_analyses (
          email_id, tenant_id,
          spf_result, spf_domain, spf_sender_ip,
          dkim_result, dkim_domain, dkim_selector,
          dmarc_result, dmarc_policy,
          return_path_mismatch, reply_to_mismatch,
          message_id_present, message_id_domain_match,
          x_mailer_kit, sender_spoofing_likely, overall_risk_score
        )
        VALUES (
          $1, $2,
          $3, $4, $5,
          $6, $7, $8,
          $9, $10,
          $11, $12,
          $13, $14,
          $15, $16, $17
        )
        RETURNING id
        "#,
        analysis.email_id,
        analysis.tenant_id,
        analysis.spf_result,
        analysis.spf_domain,
        analysis.spf_sender_ip as Option<IpAddr>,
        analysis.dkim_result,
        analysis.dkim_domain,
        analysis.dkim_selector,
        analysis.dmarc_result,
        analysis.dmarc_policy,
        analysis.return_path_mismatch,
        analysis.reply_to_mismatch,
        analysis.message_id_present,
        analysis.message_id_domain_match,
        analysis.x_mailer_kit,
        analysis.sender_spoofing_likely,
        analysis.overall_risk_score,
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| AppError::Database(format!("insert header_analyses: {e}")))?
    .id;

    // ── INSERT header_findings ───────────────────────────────────
    if !findings.is_empty() {
        let names: Vec<String> = findings.iter().map(|c| c.check_name.to_string()).collect();
        let severities: Vec<String> =
            findings.iter().map(|c| c.severity.to_string()).collect();
        let passed: Vec<bool> = findings.iter().map(|c| c.passed).collect();
        let evidence: Vec<String> = findings.iter().map(|c| c.evidence.clone()).collect();
        let raw_values: Vec<Option<String>> =
            findings.iter().map(|c| c.raw_value.clone()).collect();
        let weights: Vec<f32> = findings.iter().map(|c| c.risk_weight).collect();

        sqlx::query!(
            r#"
            INSERT INTO header_findings
              (analysis_id, email_id, check_name, severity, passed,
               evidence, raw_value, risk_weight)
            SELECT $1, $2, name, severity, passed, evidence, raw_value, weight
            FROM UNNEST(
                $3::TEXT[],
                $4::TEXT[],
                $5::BOOL[],
                $6::TEXT[],
                $7::TEXT[],
                $8::REAL[]
            ) AS t(name, severity, passed, evidence, raw_value, weight)
            "#,
            analysis_id,
            email_id,
            &names,
            &severities,
            &passed,
            &evidence,
            &raw_values as &[Option<String>],
            &weights,
        )
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::Database(format!("insert header_findings: {e}")))?;
    }

    // ── INSERT time_anomalies ────────────────────────────────────
    sqlx::query!(
        r#"
        INSERT INTO time_anomalies (
          email_id, date_header_value, earliest_hop_timestamp,
          max_hop_delay_seconds, future_dated, date_predates_received,
          suspicious_delay, timezone_anomaly,
          raw_date_header, raw_timezone_offset
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        "#,
        time_anomaly.email_id,
        time_anomaly.date_header_value,
        time_anomaly.earliest_hop_timestamp,
        time_anomaly.max_hop_delay_seconds,
        time_anomaly.future_dated,
        time_anomaly.date_predates_received,
        time_anomaly.suspicious_delay,
        time_anomaly.timezone_anomaly,
        time_anomaly.raw_date_header,
        time_anomaly.raw_timezone_offset,
    )
    .execute(&mut *tx)
    .await
    .map_err(|e| AppError::Database(format!("insert time_anomalies: {e}")))?;

    // ── INSERT dns_lookups ───────────────────────────────────────
    for lookup in dns_lookups {
        sqlx::query!(
            r#"
            INSERT INTO dns_lookups
              (email_id, query_name, query_type, response_data, success, error_message)
            VALUES ($1, $2, $3, $4, $5, $6)
            "#,
            email_id,
            lookup.query_name,
            lookup.query_type,
            &lookup.response_data,
            lookup.success,
            lookup.error_message,
        )
        .execute(&mut *tx)
        .await
        .map_err(|e| AppError::Database(format!("insert dns_lookups: {e}")))?;
    }

    tx.commit()
        .await
        .map_err(|e| AppError::Database(format!("persist_results commit: {e}")))?;

    Ok(analysis_id)
}
