//! CHECK 1 — SPF.
//!
//! Looks at `Received-SPF` and `Authentication-Results` headers and parses
//! the verdict (pass / fail / softfail / neutral / none / permerror /
//! temperror), the SPF domain (envelope-from / smtp.mailfrom), and the
//! sender IP (client-ip).

use std::net::IpAddr;

use crate::{
    checks::types::{find_all_headers, find_header, CheckResult, Severity},
    db::parser_reader::HeaderRow,
};

/// Structured SPF outcome consumed by both `header_findings` (via `check`)
/// and `header_analyses` (via `result`/`domain`/`sender_ip`).
#[derive(Debug, Clone)]
pub struct SpfOutcome {
    pub result: String,
    pub domain: Option<String>,
    pub sender_ip: Option<IpAddr>,
    pub check: CheckResult,
}

const CHECK_NAME: &str = "spf_check";

/// Run the SPF check.
pub fn run_spf_check(headers: &[HeaderRow]) -> SpfOutcome {
    // Try Received-SPF first, then Authentication-Results.
    let received_spf = find_header(headers, "Received-SPF");
    let auth_results = find_all_headers(headers, "Authentication-Results");

    // Concatenate every Authentication-Results value so we can scan one buffer.
    let auth_blob = auth_results.join("\n");

    // ── Parse the result keyword ──────────────────────────────────
    let raw_value: Option<String> = received_spf
        .map(|s| s.to_string())
        .or_else(|| {
            extract_method_result(&auth_blob, "spf").map(|(value, _)| value.to_string())
        });

    // Verdict resolution: prefer Received-SPF since it carries the canonical
    // result token; fall back to Authentication-Results spf=… otherwise.
    let verdict_source = received_spf
        .map(|s| s.to_ascii_lowercase())
        .or_else(|| {
            extract_method_result(&auth_blob, "spf").map(|(_, kw)| kw.to_string())
        });

    let result = classify(verdict_source.as_deref());

    // ── Extract spf_domain ────────────────────────────────────────
    let domain_search = received_spf
        .map(|s| s.to_string())
        .unwrap_or_else(|| auth_blob.clone());
    let domain = extract_kv(&domain_search, "envelope-from")
        .or_else(|| extract_kv(&domain_search, "smtp.mailfrom"))
        .map(|s| {
            s.trim_matches(|c: char| c == '<' || c == '>' || c.is_whitespace())
                .to_string()
        })
        .filter(|s| !s.is_empty());

    // ── Extract spf_sender_ip ─────────────────────────────────────
    let sender_ip = extract_kv(&domain_search, "client-ip")
        .and_then(|s| {
            s.trim_matches(|c: char| c == '"' || c.is_whitespace())
                .parse::<IpAddr>()
                .ok()
        });

    // ── Severity / risk / passed ──────────────────────────────────
    let (severity, risk, passed) = match result.as_str() {
        "pass" => (Severity::Info, 0.0, true),
        "fail" => (Severity::High, 0.8, false),
        "softfail" => (Severity::Medium, 0.4, false),
        "neutral" => (Severity::Low, 0.2, false),
        "none" => (Severity::Medium, 0.35, false),
        "permerror" | "temperror" => (Severity::Medium, 0.3, false),
        _ => (Severity::Medium, 0.35, false), // missing / unrecognised
    };

    let evidence = format!(
        "spf={result}, domain={}, sender_ip={}",
        domain.as_deref().unwrap_or("?"),
        sender_ip
            .map(|ip| ip.to_string())
            .unwrap_or_else(|| "?".to_string()),
    );

    let check = CheckResult {
        check_name: CHECK_NAME,
        severity,
        passed,
        evidence,
        raw_value,
        risk_weight: risk,
    };

    SpfOutcome {
        result,
        domain,
        sender_ip,
        check,
    }
}

/// Classify a free-text SPF / DMARC / DKIM verdict string into one of the
/// canonical keywords. Order matters: "softfail" must beat "fail".
pub(super) fn classify(value: Option<&str>) -> String {
    let s = match value {
        Some(v) => v.to_ascii_lowercase(),
        None => return "none".to_string(),
    };

    if s.contains("softfail") {
        "softfail".to_string()
    } else if s.contains("permerror") {
        "permerror".to_string()
    } else if s.contains("temperror") {
        "temperror".to_string()
    } else if s.contains("pass") {
        "pass".to_string()
    } else if s.contains("fail") {
        "fail".to_string()
    } else if s.contains("neutral") {
        "neutral".to_string()
    } else if s.contains("policy") {
        "policy".to_string()
    } else if s.contains("none") {
        "none".to_string()
    } else {
        "none".to_string()
    }
}

/// Find a `method=keyword` token in an Authentication-Results value.
/// Returns (full_value_segment, keyword) where keyword is the verdict
/// (pass / fail / etc.) extracted from `method=keyword`.
pub(super) fn extract_method_result<'a>(
    blob: &'a str,
    method: &str,
) -> Option<(&'a str, &'a str)> {
    let needle_eq = format!("{method}=");
    let lowered = blob.to_ascii_lowercase();
    let needle_start = lowered.find(&needle_eq)?;
    let after_eq = needle_start + needle_eq.len();

    // The keyword runs to the first whitespace, semicolon, or end of line.
    let tail = &blob[after_eq..];
    let end = tail
        .find(|c: char| c.is_whitespace() || c == ';' || c == ',')
        .unwrap_or(tail.len());
    let keyword = &tail[..end];

    // The full segment is the slice from `method=` up to the next semicolon
    // (Authentication-Results uses `;` as a method separator).
    let segment_end = blob[needle_start..]
        .find(';')
        .unwrap_or(blob.len() - needle_start);
    let segment = &blob[needle_start..needle_start + segment_end];

    Some((segment, keyword))
}

/// Generic key/value extractor: finds `key=` and returns the value up to the
/// next whitespace, semicolon, or comma. Strips surrounding quotes.
pub(super) fn extract_kv(blob: &str, key: &str) -> Option<String> {
    let needle = format!("{key}=");
    let lowered = blob.to_ascii_lowercase();
    let idx = lowered.find(&needle)?;
    let start = idx + needle.len();
    let tail = &blob[start..];
    let end = tail
        .find(|c: char| c.is_whitespace() || c == ';' || c == ',')
        .unwrap_or(tail.len());
    let value = tail[..end].trim().trim_matches('"');
    if value.is_empty() {
        None
    } else {
        Some(value.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn h(name: &str, value: &str) -> HeaderRow {
        HeaderRow {
            header_name: name.to_string(),
            header_value: value.to_string(),
            position: 0,
        }
    }

    #[test]
    fn spf_pass_received_spf() {
        let hs = vec![h(
            "Received-SPF",
            "Pass (mailfrom) identity=mailfrom; client-ip=192.0.2.5; envelope-from=<sender@example.com>",
        )];
        let out = run_spf_check(&hs);
        assert_eq!(out.result, "pass");
        assert!(out.check.passed);
        assert_eq!(out.domain.as_deref(), Some("sender@example.com"));
        assert_eq!(out.sender_ip.unwrap().to_string(), "192.0.2.5");
    }

    #[test]
    fn spf_fail_via_auth_results() {
        let hs = vec![h(
            "Authentication-Results",
            "mx.example.com; spf=fail smtp.mailfrom=evil.com",
        )];
        let out = run_spf_check(&hs);
        assert_eq!(out.result, "fail");
        assert!(!out.check.passed);
        assert!((out.check.risk_weight - 0.8).abs() < 1e-6);
    }

    #[test]
    fn spf_softfail_beats_fail() {
        let hs = vec![h("Received-SPF", "Softfail")];
        let out = run_spf_check(&hs);
        assert_eq!(out.result, "softfail");
    }

    #[test]
    fn spf_missing() {
        let out = run_spf_check(&[]);
        assert_eq!(out.result, "none");
        assert!((out.check.risk_weight - 0.35).abs() < 1e-6);
    }
}
