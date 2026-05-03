//! CHECK 6 — Message-ID analysis.
//!
//! Validates presence, well-formedness, and domain consistency.
//! Also flags well-known suspicious patterns:
//!   - mail.gmail.com appearing in a non-gmail.com From
//!   - hex-only local part > 32 chars (bot-generated)
//!   - bracketed IP literal as the right-hand side ([1.2.3.4])

use crate::checks::types::{email_domain, CheckResult, Severity};

#[derive(Debug, Clone)]
pub struct MessageIdOutcome {
    pub present: bool,
    pub domain_match: bool,
    pub check: CheckResult,
}

const CHECK_NAME: &str = "message_id_analysis";

pub fn run_message_id_check(
    message_id: Option<&str>,
    from_address: Option<&str>,
) -> MessageIdOutcome {
    let raw_value = message_id.map(|s| s.to_string());
    let from_domain = from_address.and_then(email_domain);

    // (a) presence
    let trimmed = message_id.map(|s| s.trim()).unwrap_or("");
    if trimmed.is_empty() {
        return MessageIdOutcome {
            present: false,
            domain_match: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Medium,
                passed: false,
                evidence: "Message-ID is missing or empty".to_string(),
                raw_value,
                risk_weight: 0.4,
            },
        };
    }

    // (b) format: <local@domain>, single @, brackets present, no internal spaces
    let inner = strip_angles(trimmed);
    let valid_format = inner.contains('@')
        && trimmed.starts_with('<')
        && trimmed.ends_with('>')
        && inner.matches('@').count() == 1
        && !inner.chars().any(|c| c.is_whitespace());

    if !valid_format {
        return MessageIdOutcome {
            present: true,
            domain_match: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Medium,
                passed: false,
                evidence: format!("Message-ID malformed: {trimmed}"),
                raw_value,
                risk_weight: 0.45,
            },
        };
    }

    // Split local @ domain (we already know there's exactly one @).
    let at = inner.find('@').unwrap_or(inner.len());
    let local = &inner[..at];
    let domain = &inner[at + 1..];
    let domain_lower = domain.to_ascii_lowercase();

    // (d) suspicious patterns — checked before the (c) domain compare so the
    // strongest finding wins.
    if domain.starts_with('[') && domain.ends_with(']') {
        return MessageIdOutcome {
            present: true,
            domain_match: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::High,
                passed: false,
                evidence: format!("Message-ID domain is an IP literal: {domain}"),
                raw_value,
                risk_weight: 0.6,
            },
        };
    }

    if local.len() > 32 && local.chars().all(|c| c.is_ascii_hexdigit()) {
        return MessageIdOutcome {
            present: true,
            domain_match: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Medium,
                passed: false,
                evidence: format!(
                    "Message-ID local-part is {}-char hex-only — likely bot-generated",
                    local.len()
                ),
                raw_value,
                risk_weight: 0.45,
            },
        };
    }

    if domain_lower.contains("mail.gmail.com")
        && from_domain.as_deref().map(|d| d != "gmail.com").unwrap_or(false)
    {
        return MessageIdOutcome {
            present: true,
            domain_match: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Medium,
                passed: false,
                evidence: format!(
                    "Message-ID domain '{domain}' impersonates Gmail but From is {}",
                    from_domain.as_deref().unwrap_or("?")
                ),
                raw_value,
                risk_weight: 0.45,
            },
        };
    }

    // (c) domain match
    let from_domain_str = from_domain.as_deref().unwrap_or("");
    let domain_match =
        !from_domain_str.is_empty() && domain_matches(&domain_lower, from_domain_str);

    if !from_domain_str.is_empty() && !domain_match {
        return MessageIdOutcome {
            present: true,
            domain_match: false,
            check: CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Medium,
                passed: false,
                evidence: format!(
                    "Message-ID domain '{domain}' differs from From domain '{from_domain_str}'"
                ),
                raw_value,
                risk_weight: 0.35,
            },
        };
    }

    MessageIdOutcome {
        present: true,
        domain_match,
        check: CheckResult {
            check_name: CHECK_NAME,
            severity: Severity::Info,
            passed: true,
            evidence: format!("Message-ID well-formed and domain matches From: {trimmed}"),
            raw_value,
            risk_weight: 0.0,
        },
    }
}

/// Strip the surrounding `<` / `>` from a Message-ID, if present.
fn strip_angles(s: &str) -> &str {
    s.strip_prefix('<')
        .and_then(|s| s.strip_suffix('>'))
        .unwrap_or(s)
}

/// True when `mid_domain` matches `from_domain` exactly OR is a subdomain.
fn domain_matches(mid_domain: &str, from_domain: &str) -> bool {
    if mid_domain == from_domain {
        return true;
    }
    let suffix = format!(".{from_domain}");
    mid_domain.ends_with(&suffix)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_message_id() {
        let r = run_message_id_check(None, Some("a@example.com"));
        assert!(!r.present);
        assert!(!r.check.passed);
        assert!((r.check.risk_weight - 0.4).abs() < 1e-6);
    }

    #[test]
    fn well_formed_matching() {
        let r = run_message_id_check(
            Some("<abc.123@example.com>"),
            Some("a@example.com"),
        );
        assert!(r.present);
        assert!(r.domain_match);
        assert!(r.check.passed);
    }

    #[test]
    fn ip_literal_high() {
        let r = run_message_id_check(
            Some("<abc@[10.0.0.1]>"),
            Some("a@example.com"),
        );
        assert_eq!(r.check.severity, Severity::High);
        assert!((r.check.risk_weight - 0.6).abs() < 1e-6);
    }

    #[test]
    fn hex_local_part_flagged() {
        let r = run_message_id_check(
            Some("<deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef@example.com>"),
            Some("a@example.com"),
        );
        assert!(!r.check.passed);
        assert!((r.check.risk_weight - 0.45).abs() < 1e-6);
    }

    #[test]
    fn malformed() {
        let r = run_message_id_check(Some("no-brackets@example.com"), None);
        assert!(!r.check.passed);
        assert!((r.check.risk_weight - 0.45).abs() < 1e-6);
    }

    #[test]
    fn gmail_impersonation() {
        let r = run_message_id_check(
            Some("<abc@mail.gmail.com>"),
            Some("a@evil.com"),
        );
        assert!(!r.check.passed);
        assert_eq!(r.check.severity, Severity::Medium);
    }

    #[test]
    fn cross_domain_message_id() {
        let r = run_message_id_check(
            Some("<abc@other.com>"),
            Some("a@example.com"),
        );
        assert!(!r.check.passed);
        assert_eq!(r.check.severity, Severity::Medium);
        assert!((r.check.risk_weight - 0.35).abs() < 1e-6);
    }
}
