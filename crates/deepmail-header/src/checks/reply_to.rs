//! CHECK 5 — Reply-To / From domain mismatch.

use crate::checks::types::{email_domain, CheckResult, Severity};

#[derive(Debug, Clone)]
pub struct ReplyToOutcome {
    pub mismatch: bool,
    pub check: CheckResult,
}

const CHECK_NAME: &str = "reply_to_mismatch";

pub fn run_reply_to_check(
    from_address: Option<&str>,
    reply_to: Option<&str>,
) -> ReplyToOutcome {
    let from_domain = from_address.and_then(email_domain);
    let rt_domain = reply_to.and_then(email_domain);
    let raw_value = reply_to.map(|s| s.to_string());

    match (from_domain.as_deref(), rt_domain.as_deref()) {
        (Some(from_d), Some(rt_d)) if from_d == rt_d => ReplyToOutcome {
            mismatch: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Info,
                passed: true,
                evidence: format!("from_domain={from_d} matches reply_to_domain={rt_d}"),
                raw_value,
                risk_weight: 0.0,
            },
        },
        (Some(from_d), Some(rt_d)) => ReplyToOutcome {
            mismatch: true,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::High,
                passed: false,
                evidence: format!("from_domain={from_d} != reply_to_domain={rt_d}"),
                raw_value,
                risk_weight: 0.65,
            },
        },
        // Reply-To absent is not a finding (most legitimate mail omits it).
        (_, None) => ReplyToOutcome {
            mismatch: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Info,
                passed: true,
                evidence: "Reply-To absent".to_string(),
                raw_value,
                risk_weight: 0.0,
            },
        },
        (None, Some(rt_d)) => ReplyToOutcome {
            mismatch: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Low,
                passed: true,
                evidence: format!(
                    "From address missing — cannot compare to reply_to_domain={rt_d}"
                ),
                raw_value,
                risk_weight: 0.0,
            },
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mismatch_flagged() {
        let r = run_reply_to_check(Some("a@bank.com"), Some("attacker@evil.com"));
        assert!(r.mismatch);
        assert!(!r.check.passed);
        assert_eq!(r.check.severity, Severity::High);
        assert!((r.check.risk_weight - 0.65).abs() < 1e-6);
        assert!(r.check.evidence.contains("bank.com"));
        assert!(r.check.evidence.contains("evil.com"));
    }

    #[test]
    fn matching_reply_to_passes() {
        let r = run_reply_to_check(Some("a@bank.com"), Some("support@bank.com"));
        assert!(!r.mismatch);
        assert!(r.check.passed);
    }

    #[test]
    fn absent_reply_to_passes() {
        let r = run_reply_to_check(Some("a@bank.com"), None);
        assert!(!r.mismatch);
        assert!(r.check.passed);
    }
}
