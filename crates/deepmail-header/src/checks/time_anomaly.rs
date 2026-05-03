//! CHECK 8 — Time anomaly checks.
//!
//! Sub-checks:
//!   a) future_dated:        date_header > now() + 5 minutes
//!   b) date_predates_recv:  date_header < earliest_hop_timestamp - 1 hour
//!   c) suspicious_delay:    any hop's delay_seconds > 3600
//!   d) timezone_anomaly:    raw Date-header offset outside ±14:00
//!
//! The single CheckResult uses the highest severity / risk_weight among
//! the triggered sub-checks. Sub-check booleans flow into time_anomalies
//! regardless of whether any fired.

use chrono::{DateTime, Duration, Utc};
use regex::Regex;
use std::sync::OnceLock;

use crate::{
    checks::types::{find_header, CheckResult, Severity},
    db::parser_reader::{HeaderRow, HopRow},
};

const CHECK_NAME: &str = "time_anomaly_check";

#[derive(Debug, Clone)]
pub struct TimeAnomalyOutcome {
    pub date_header_value: Option<DateTime<Utc>>,
    pub earliest_hop_timestamp: Option<DateTime<Utc>>,
    pub max_hop_delay_seconds: Option<i32>,
    pub future_dated: bool,
    pub date_predates_received: bool,
    pub suspicious_delay: bool,
    pub timezone_anomaly: bool,
    pub raw_date_header: Option<String>,
    pub raw_timezone_offset: Option<String>,
    pub check: CheckResult,
}

pub fn run_time_anomaly_check(
    date_header: Option<DateTime<Utc>>,
    headers: &[HeaderRow],
    hops: &[HopRow],
    now: DateTime<Utc>,
) -> TimeAnomalyOutcome {
    let raw_date_header = find_header(headers, "Date").map(|s| s.to_string());

    let earliest_hop_timestamp = hops.iter().filter_map(|h| h.timestamp).min();
    let max_hop_delay_seconds = hops.iter().filter_map(|h| h.delay_seconds).max();

    // (a) future_dated — more than 5 minutes ahead of now
    let future_dated = match date_header {
        Some(dt) => dt > now + Duration::minutes(5),
        None => false,
    };

    // (b) date_predates_received
    let date_predates_received = match (date_header, earliest_hop_timestamp) {
        (Some(d), Some(h)) => d < h - Duration::hours(1),
        _ => false,
    };

    // (c) suspicious_delay
    let suspicious_delay = max_hop_delay_seconds.map(|d| d > 3600).unwrap_or(false);

    // (d) timezone_anomaly
    let raw_offset = raw_date_header.as_deref().and_then(extract_offset);
    let timezone_anomaly = match raw_offset.as_deref() {
        Some(off) => offset_minutes(off).map(|m| m.abs() > 14 * 60).unwrap_or(true),
        None => false,
    };

    // Aggregate severity: take the worst triggered sub-check.
    let mut findings: Vec<(Severity, f32, &'static str)> = Vec::new();
    if future_dated {
        findings.push((Severity::High, 0.6, "future_dated"));
    }
    if date_predates_received {
        findings.push((Severity::Medium, 0.4, "date_predates_received"));
    }
    if suspicious_delay {
        findings.push((Severity::Low, 0.25, "suspicious_delay"));
    }
    if timezone_anomaly {
        findings.push((Severity::Medium, 0.5, "timezone_anomaly"));
    }

    let (severity, risk, passed, evidence) = if findings.is_empty() {
        (
            Severity::Info,
            0.0,
            true,
            "no time anomalies detected".to_string(),
        )
    } else {
        let worst = findings
            .iter()
            .max_by_key(|(s, _, _)| s.rank())
            .copied()
            .unwrap_or((Severity::Info, 0.0, "none"));
        let names: Vec<&str> = findings.iter().map(|(_, _, n)| *n).collect();
        (
            worst.0,
            worst.1,
            false,
            format!("anomalies: {}", names.join(", ")),
        )
    };

    let check = CheckResult {
        check_name: CHECK_NAME,
        severity,
        passed,
        evidence,
        raw_value: raw_date_header.clone(),
        risk_weight: risk,
    };

    TimeAnomalyOutcome {
        date_header_value: date_header,
        earliest_hop_timestamp,
        max_hop_delay_seconds,
        future_dated,
        date_predates_received,
        suspicious_delay,
        timezone_anomaly,
        raw_date_header,
        raw_timezone_offset: raw_offset,
        check,
    }
}

/// Extract a `+HHMM` / `-HHMM` (or `±HH:MM`) timezone offset from a raw
/// Date-header string. Returns the literal offset token (e.g., "+0400").
fn extract_offset(raw: &str) -> Option<String> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let re_opt = RE.get_or_init(|| Regex::new(r"([+-])(\d{2}):?(\d{2})").ok());
    let re = re_opt.as_ref()?;
    let caps = re.captures(raw)?;
    let sign = caps.get(1)?.as_str();
    let hh = caps.get(2)?.as_str();
    let mm = caps.get(3)?.as_str();
    Some(format!("{sign}{hh}{mm}"))
}

/// Convert an offset token like `+0400` to total minutes east of UTC.
fn offset_minutes(token: &str) -> Option<i32> {
    if token.len() != 5 {
        return None;
    }
    let sign: i32 = match token.chars().next()? {
        '+' => 1,
        '-' => -1,
        _ => return None,
    };
    let hh: i32 = token.get(1..3)?.parse().ok()?;
    let mm: i32 = token.get(3..5)?.parse().ok()?;
    Some(sign * (hh * 60 + mm))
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

    fn now() -> DateTime<Utc> {
        DateTime::parse_from_rfc3339("2026-01-01T00:00:00Z")
            .unwrap()
            .with_timezone(&Utc)
    }

    #[test]
    fn no_anomalies_passes() {
        let dt = now() - Duration::minutes(2);
        let r = run_time_anomaly_check(Some(dt), &[h("Date", "Wed, 31 Dec 2025 23:58:00 +0000")], &[], now());
        assert!(r.check.passed);
        assert!(!r.future_dated);
        assert!(!r.timezone_anomaly);
    }

    #[test]
    fn future_dated_flagged() {
        let dt = now() + Duration::hours(1);
        let r = run_time_anomaly_check(Some(dt), &[], &[], now());
        assert!(r.future_dated);
        assert_eq!(r.check.severity, Severity::High);
        assert!((r.check.risk_weight - 0.6).abs() < 1e-6);
    }

    #[test]
    fn predates_received() {
        let dt = now() - Duration::hours(5);
        let hop = HopRow {
            hop_index: 0,
            from_host: None,
            from_ip: None,
            by_host: None,
            by_ip: None,
            with_protocol: None,
            timestamp: Some(now() - Duration::hours(1)),
            delay_seconds: None,
        };
        let r = run_time_anomaly_check(Some(dt), &[], &[hop], now());
        assert!(r.date_predates_received);
    }

    #[test]
    fn suspicious_delay() {
        let hop = HopRow {
            hop_index: 0,
            from_host: None,
            from_ip: None,
            by_host: None,
            by_ip: None,
            with_protocol: None,
            timestamp: None,
            delay_seconds: Some(7200),
        };
        let r = run_time_anomaly_check(None, &[], &[hop], now());
        assert!(r.suspicious_delay);
        assert_eq!(r.max_hop_delay_seconds, Some(7200));
    }

    #[test]
    fn invalid_timezone_offset() {
        let r = run_time_anomaly_check(
            None,
            &[h("Date", "Wed, 31 Dec 2025 23:58:00 +1500")],
            &[],
            now(),
        );
        assert!(r.timezone_anomaly);
        assert_eq!(r.check.severity, Severity::Medium);
    }

    #[test]
    fn valid_extreme_timezone_passes() {
        let r = run_time_anomaly_check(
            None,
            &[h("Date", "Wed, 31 Dec 2025 23:58:00 +1400")],
            &[],
            now(),
        );
        assert!(!r.timezone_anomaly);
    }
}
