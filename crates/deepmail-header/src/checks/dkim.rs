//! CHECK 2 — DKIM.
//!
//! Reads the `Authentication-Results` header(s) and parses the `dkim=…`
//! verdict, plus the signing domain (`header.d=`) and selector
//! (`header.s=`).

use crate::{
    checks::{
        spf::{classify, extract_kv, extract_method_result},
        types::{find_all_headers, CheckResult, Severity},
    },
    db::parser_reader::HeaderRow,
};

#[derive(Debug, Clone)]
pub struct DkimOutcome {
    pub result: String,
    pub domain: Option<String>,
    pub selector: Option<String>,
    pub check: CheckResult,
}

const CHECK_NAME: &str = "dkim_check";

pub fn run_dkim_check(headers: &[HeaderRow]) -> DkimOutcome {
    let auth_blob = find_all_headers(headers, "Authentication-Results").join("\n");
    let dkim_segment = extract_method_result(&auth_blob, "dkim");

    let raw_value = dkim_segment.map(|(seg, _)| seg.to_string());
    let verdict = dkim_segment.map(|(_, kw)| kw.to_string());
    let result = classify(verdict.as_deref());

    let segment_text = dkim_segment.map(|(seg, _)| seg).unwrap_or("");
    let domain = extract_kv(segment_text, "header.d").or_else(|| extract_kv(segment_text, "d"));
    let selector =
        extract_kv(segment_text, "header.s").or_else(|| extract_kv(segment_text, "s"));

    let (severity, risk, passed) = match result.as_str() {
        "pass" => (Severity::Info, 0.0, true),
        "fail" => (Severity::High, 0.75, false),
        "none" => (Severity::Medium, 0.4, false),
        "policy" => (Severity::Low, 0.2, false),
        "permerror" | "temperror" => (Severity::Medium, 0.3, false),
        _ => (Severity::Medium, 0.35, false),
    };

    let evidence = format!(
        "dkim={result}, header.d={}, header.s={}",
        domain.as_deref().unwrap_or("?"),
        selector.as_deref().unwrap_or("?"),
    );

    let check = CheckResult {
        check_name: CHECK_NAME,
        severity,
        passed,
        evidence,
        raw_value,
        risk_weight: risk,
    };

    DkimOutcome {
        result,
        domain,
        selector,
        check,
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
    fn dkim_pass() {
        let hs = vec![h(
            "Authentication-Results",
            "mx; dkim=pass header.d=example.com header.s=selector1",
        )];
        let out = run_dkim_check(&hs);
        assert_eq!(out.result, "pass");
        assert!(out.check.passed);
        assert_eq!(out.domain.as_deref(), Some("example.com"));
        assert_eq!(out.selector.as_deref(), Some("selector1"));
    }

    #[test]
    fn dkim_fail() {
        let hs = vec![h("Authentication-Results", "mx; dkim=fail")];
        let out = run_dkim_check(&hs);
        assert_eq!(out.result, "fail");
        assert!((out.check.risk_weight - 0.75).abs() < 1e-6);
    }

    #[test]
    fn dkim_missing() {
        let out = run_dkim_check(&[]);
        assert_eq!(out.result, "none");
        assert!((out.check.risk_weight - 0.35).abs() < 1e-6);
    }
}
