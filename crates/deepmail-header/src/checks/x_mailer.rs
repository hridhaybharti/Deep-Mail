//! CHECK 7 — X-Mailer fingerprint.
//!
//! Returns `None` (no finding) if `x_mailer` is absent — the spec says
//! "skip this check entirely" for missing/empty values. Otherwise classifies
//! the MUA against a small allowlist + suspicious-substring set.

use crate::checks::types::{CheckResult, Severity};

#[derive(Debug, Clone)]
pub struct XMailerOutcome {
    pub kit_name: Option<String>,
    pub check: Option<CheckResult>,
}

const CHECK_NAME: &str = "x_mailer_fingerprint";

pub fn run_x_mailer_check(x_mailer: Option<&str>) -> XMailerOutcome {
    let raw = match x_mailer {
        Some(v) if !v.trim().is_empty() => v.trim().to_string(),
        _ => {
            return XMailerOutcome {
                kit_name: None,
                check: None,
            }
        }
    };

    let lower = raw.to_ascii_lowercase();
    let raw_value = Some(raw.clone());

    // Hard-block patterns first.
    if lower.contains("hack") || lower.contains("spammer") {
        return XMailerOutcome {
            kit_name: Some("malicious-marker".to_string()),
            check: Some(CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Critical,
                passed: false,
                evidence: format!(
                    "X-Mailer contains malicious marker token: {raw}"
                ),
                raw_value,
                risk_weight: 1.0,
            }),
        };
    }

    // PHPMailer with version < 6: "PHPMailer 5.x" / "PHPMailer-5.x.y".
    if lower.contains("phpmailer") {
        if let Some(major) = phpmailer_major_version(&lower) {
            if major < 6 {
                return XMailerOutcome {
                    kit_name: Some("PHPMailer-old".to_string()),
                    check: Some(CheckResult {
                        check_name: CHECK_NAME,
                        severity: Severity::Medium,
                        passed: false,
                        evidence: format!(
                            "PHPMailer major version {major} (< 6) detected: {raw}"
                        ),
                        raw_value,
                        risk_weight: 0.4,
                    }),
                };
            }
        } else {
            // Unknown PHPMailer version — still record but at lower severity.
            return XMailerOutcome {
                kit_name: Some("PHPMailer-old".to_string()),
                check: Some(CheckResult {
                    check_name: CHECK_NAME,
                    severity: Severity::Medium,
                    passed: false,
                    evidence: format!(
                        "PHPMailer with no parseable version (treating as old): {raw}"
                    ),
                    raw_value,
                    risk_weight: 0.4,
                }),
            };
        }
    }

    // Swiftmailer: legitimate but flag at Low severity (per spec).
    if lower.contains("swiftmailer") {
        return XMailerOutcome {
            kit_name: Some("Swiftmailer".to_string()),
            check: Some(CheckResult {
                check_name: CHECK_NAME,
                severity: Severity::Low,
                passed: true,
                evidence: format!("Swiftmailer detected: {raw}"),
                raw_value,
                risk_weight: 0.1,
            }),
        };
    }

    // Known-clean mailers.
    if lower.contains("microsoft outlook") {
        return clean(raw, raw_value, "Microsoft-Outlook");
    }
    if lower.contains("apple mail") {
        return clean(raw, raw_value, "Apple-Mail");
    }
    if lower.contains("mimecast") {
        return clean(raw, raw_value, "Mimecast");
    }
    if lower.contains("sendgrid") {
        return clean(raw, raw_value, "SendGrid");
    }

    // Unknown MUA — still record an Info finding so we have an audit trail.
    XMailerOutcome {
        kit_name: None,
        check: Some(CheckResult {
            check_name: CHECK_NAME,
            severity: Severity::Info,
            passed: true,
            evidence: format!("Unrecognised X-Mailer: {raw}"),
            raw_value,
            risk_weight: 0.0,
        }),
    }
}

fn clean(raw: String, raw_value: Option<String>, kit: &str) -> XMailerOutcome {
    XMailerOutcome {
        kit_name: Some(kit.to_string()),
        check: Some(CheckResult {
            check_name: CHECK_NAME,
            severity: Severity::Info,
            passed: true,
            evidence: format!("Recognised clean MUA ({kit}): {raw}"),
            raw_value,
            risk_weight: 0.0,
        }),
    }
}

/// Try to extract the major version digit from "phpmailer N.x.y" / "PHPMailer-N.x"
/// in the supplied lowercase haystack. Returns `None` if no digit follows.
fn phpmailer_major_version(lower_haystack: &str) -> Option<u32> {
    let idx = lower_haystack.find("phpmailer")? + "phpmailer".len();
    let tail = &lower_haystack[idx..];

    // Walk past separators (' ', '-', '/', '_', ':', 'v') until we hit a digit.
    let mut chars = tail.chars().peekable();
    while let Some(&c) = chars.peek() {
        if c.is_ascii_digit() {
            break;
        }
        if matches!(c, ' ' | '-' | '/' | '_' | ':' | 'v' | 'V') {
            chars.next();
            continue;
        }
        // Anything else means there's no version directly after the keyword.
        return None;
    }

    let mut digits = String::new();
    while let Some(&c) = chars.peek() {
        if c.is_ascii_digit() {
            digits.push(c);
            chars.next();
        } else {
            break;
        }
    }
    digits.parse::<u32>().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absent_skips_entirely() {
        let r = run_x_mailer_check(None);
        assert!(r.check.is_none());
        let r = run_x_mailer_check(Some("   "));
        assert!(r.check.is_none());
    }

    #[test]
    fn outlook_clean() {
        let r = run_x_mailer_check(Some("Microsoft Outlook 16.0"));
        let c = r.check.expect("should produce finding");
        assert!(c.passed);
        assert_eq!(c.severity, Severity::Info);
    }

    #[test]
    fn phpmailer_old() {
        let r = run_x_mailer_check(Some("PHPMailer 5.2.27"));
        let c = r.check.expect("should produce finding");
        assert!(!c.passed);
        assert_eq!(c.severity, Severity::Medium);
        assert!((c.risk_weight - 0.4).abs() < 1e-6);
        assert_eq!(r.kit_name.as_deref(), Some("PHPMailer-old"));
    }

    #[test]
    fn phpmailer_modern_unflagged() {
        let r = run_x_mailer_check(Some("PHPMailer 6.8.1"));
        let c = r.check.expect("should produce finding");
        // Modern PHPMailer falls through to "unknown" Info path.
        assert!(c.passed);
        assert_eq!(c.severity, Severity::Info);
    }

    #[test]
    fn malicious_marker() {
        let r = run_x_mailer_check(Some("HackTool v3.0"));
        let c = r.check.expect("should produce finding");
        assert_eq!(c.severity, Severity::Critical);
        assert!((c.risk_weight - 1.0).abs() < 1e-6);
    }

    #[test]
    fn swiftmailer_flagged_low() {
        let r = run_x_mailer_check(Some("Swiftmailer 6.0"));
        let c = r.check.expect("should produce finding");
        assert_eq!(c.severity, Severity::Low);
    }
}
