//! Shared types used by every check module.

use std::fmt;

use serde::{Serialize, Serializer};

/// Severity label persisted to `header_findings.severity`.
///
/// Display form matches the CHECK constraint on the column:
/// `info | low | medium | high | critical`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Severity {
    Info,
    Low,
    Medium,
    High,
    Critical,
}

impl fmt::Display for Severity {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            Severity::Info => "info",
            Severity::Low => "low",
            Severity::Medium => "medium",
            Severity::High => "high",
            Severity::Critical => "critical",
        };
        f.write_str(s)
    }
}

impl Serialize for Severity {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

impl Severity {
    /// Maximum severity wins when aggregating sub-checks (e.g. time anomaly).
    pub fn rank(self) -> u8 {
        match self {
            Severity::Info => 0,
            Severity::Low => 1,
            Severity::Medium => 2,
            Severity::High => 3,
            Severity::Critical => 4,
        }
    }
}

/// Persistable result of a single check.
#[derive(Debug, Clone, Serialize)]
pub struct CheckResult {
    pub check_name: &'static str,
    pub severity: Severity,
    pub passed: bool,
    pub evidence: String,
    pub raw_value: Option<String>,
    pub risk_weight: f32,
}

/// Helper for case-insensitive header lookup over the raw `email_headers`
/// rows. Returns the first matching value, trimmed of trailing whitespace.
pub fn find_header<'a>(
    headers: &'a [crate::db::parser_reader::HeaderRow],
    name: &str,
) -> Option<&'a str> {
    let target = name.to_ascii_lowercase();
    headers
        .iter()
        .find(|h| h.header_name.eq_ignore_ascii_case(&target))
        .map(|h| h.header_value.trim())
}

/// Find every header with `name` (case-insensitive), preserving order.
pub fn find_all_headers<'a>(
    headers: &'a [crate::db::parser_reader::HeaderRow],
    name: &str,
) -> Vec<&'a str> {
    let target = name.to_ascii_lowercase();
    headers
        .iter()
        .filter(|h| h.header_name.eq_ignore_ascii_case(&target))
        .map(|h| h.header_value.trim())
        .collect()
}

/// Extract the lowercase domain part of an email address (substring after
/// the last `@`, with surrounding angle brackets / whitespace stripped).
pub fn email_domain(addr: &str) -> Option<String> {
    let cleaned = addr
        .trim()
        .trim_start_matches('<')
        .trim_end_matches('>')
        .trim();
    let at = cleaned.rfind('@')?;
    let dom = &cleaned[at + 1..];
    if dom.is_empty() {
        None
    } else {
        Some(dom.trim().to_ascii_lowercase())
    }
}
