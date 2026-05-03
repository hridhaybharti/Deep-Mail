//! CHECK 3 — DMARC.
//!
//! Reads `Authentication-Results` for the `dmarc=…` verdict and the policy
//! token (`p=`). Risk weights mirror the SPF check.

use crate::{
    checks::{
        spf::{classify, extract_kv, extract_method_result},
        types::{find_all_headers, CheckResult, Severity},
    },
    db::parser_reader::HeaderRow,
};

#[derive(Debug, Clone)]
pub struct DmarcOutcome {
    pub result: String,
    pub policy: Option<String>,
    pub check: CheckResult,
}

const CHECK_NAME: &str = "dmarc_check";

pub fn run_dmarc_check(headers: &[HeaderRow]) -> DmarcOutcome {
    let auth_blob = find_all_headers(headers, "Authentication-Results").join("\n");
    let dmarc_segment = extract_method_result(&auth_blob, "dmarc");

    let raw_value = dmarc_segment.map(|(seg, _)| seg.to_string());
    let verdict = dmarc_segment.map(|(_, kw)| kw.to_string());
    let result = classify(verdict.as_deref());

    // DMARC policy token: search whole Authentication-Results blob (not just
    // the dmarc segment) — mailers occasionally split the comment into a
    // separate method clause.
    let policy = extract_kv(&auth_blob, "p")
        .filter(|p| matches!(p.as_str(), "none" | "quarantine" | "reject"));

    let (severity, risk, passed) = match result.as_str() {
        "pass" => (Severity::Info, 0.0, true),
        "fail" => (Severity::High, 0.75, false),
        "softfail" => (Severity::Medium, 0.4, false),
        "neutral" => (Severity::Low, 0.2, false),
        "none" => (Severity::Medium, 0.35, false),
        "permerror" | "temperror" => (Severity::Medium, 0.3, false),
        _ => (Severity::Medium, 0.35, false),
    };

    let evidence = format!(
        "dmarc={result}, policy={}",
        policy.as_deref().unwrap_or("?"),
    );

    let check = CheckResult {
        check_name: CHECK_NAME,
        severity,
        passed,
        evidence,
        raw_value,
        risk_weight: risk,
    };

    DmarcOutcome {
        result,
        policy,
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
    fn dmarc_pass_with_policy() {
        let hs = vec![h(
            "Authentication-Results",
            "mx; dmarc=pass header.from=example.com p=reject",
        )];
        let out = run_dmarc_check(&hs);
        assert_eq!(out.result, "pass");
        assert_eq!(out.policy.as_deref(), Some("reject"));
        assert!(out.check.passed);
    }

    #[test]
    fn dmarc_missing() {
        let out = run_dmarc_check(&[]);
        assert_eq!(out.result, "none");
        assert!((out.check.risk_weight - 0.35).abs() < 1e-6);
    }
}
