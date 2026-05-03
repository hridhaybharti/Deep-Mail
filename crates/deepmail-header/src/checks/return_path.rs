//! CHECK 4 — Return-Path / From domain mismatch.

use crate::checks::types::{email_domain, CheckResult, Severity};

#[derive(Debug, Clone)]
pub struct ReturnPathOutcome {
    pub mismatch: bool,
    pub check: CheckResult,
}

const CHECK_NAME: &str = "return_path_mismatch";

pub fn run_return_path_check(
    from_address: Option<&str>,
    return_path: Option<&str>,
) -> ReturnPathOutcome {
    let from_domain = from_address.and_then(email_domain);
    let rp_domain = return_path.and_then(email_domain);

    let raw_value = return_path.map(|s| s.to_string());

    match (from_domain.as_deref(), rp_domain.as_deref()) {
        (Some(from_d), Some(rp_d)) if from_d == rp_d => ReturnPathOutcome {
            mismatch: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Info,
                passed: true,
                evidence: format!("from_domain={from_d} matches return_path_domain={rp_d}"),
                raw_value,
                risk_weight: 0.0,
            },
        },
        (Some(from_d), Some(rp_d)) => ReturnPathOutcome {
            mismatch: true,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::High,
                passed: false,
                evidence: format!("from_domain={from_d} != return_path_domain={rp_d}"),
                raw_value,
                risk_weight: 0.7,
            },
        },
        (_, None) => ReturnPathOutcome {
            mismatch: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Low,
                passed: true,
                evidence: "Return-Path absent — not an anomaly by itself".to_string(),
                raw_value,
                risk_weight: 0.15,
            },
        },
        (None, Some(_)) => ReturnPathOutcome {
            mismatch: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Low,
                passed: true,
                evidence: "From address missing — cannot compare to Return-Path".to_string(),
                raw_value,
                risk_weight: 0.15,
            },
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches() {
        let r = run_return_path_check(Some("a@example.com"), Some("<bounces@example.com>"));
        assert!(!r.mismatch);
        assert!(r.check.passed);
    }

    #[test]
    fn mismatches() {
        let r = run_return_path_check(Some("a@example.com"), Some("<x@evil.com>"));
        assert!(r.mismatch);
        assert!(!r.check.passed);
        assert!((r.check.risk_weight - 0.7).abs() < 1e-6);
    }

    #[test]
    fn return_path_missing() {
        let r = run_return_path_check(Some("a@example.com"), None);
        assert!(!r.mismatch);
        assert!(r.check.passed);
        assert_eq!(r.check.severity, Severity::Low);
    }
}
