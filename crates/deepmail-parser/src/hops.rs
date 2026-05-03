//! Parse Received: headers into structured hop records.
//!
//! RFC 5321 / RFC 7231 Received header format:
//!   Received: from {from_host} ({from_ip}) by {by_host} with {protocol}; {date}
//!
//! Real-world Received headers deviate significantly from this format.
//! This parser uses pattern matching rather than strict grammar.

use chrono::{DateTime, Utc};
use std::net::IpAddr;

/// One parsed Received: header hop.
#[derive(Debug, Clone)]
pub struct ReceivedHop {
    pub hop_index: i32,
    pub from_host: Option<String>,
    pub from_ip: Option<IpAddr>,
    pub by_host: Option<String>,
    pub by_ip: Option<IpAddr>,
    pub with_protocol: Option<String>,
    pub timestamp: Option<DateTime<Utc>>,
    pub delay_seconds: Option<i32>,
    pub raw_value: String,
}

/// Parse a list of raw Received: header values into structured hops.
///
/// `raw_values` is a slice of raw Received: header values (without the
/// "Received:" prefix), in the order they appear in the email (top to bottom).
/// We reverse the order so hop_index=0 is the innermost (closest to sender).
pub fn parse_received_headers(raw_values: &[String]) -> Vec<ReceivedHop> {
    // Reverse: innermost Received: header is last in the email
    let reversed: Vec<&String> = raw_values.iter().rev().collect();
    let mut hops = Vec::with_capacity(reversed.len());

    for (idx, raw) in reversed.iter().enumerate() {
        let hop = parse_single_received(raw, idx as i32);
        hops.push(hop);
    }

    // Compute delay_seconds between consecutive hops
    for i in 1..hops.len() {
        if let (Some(prev_ts), Some(curr_ts)) =
            (hops[i - 1].timestamp, hops[i].timestamp)
        {
            let delta = curr_ts.signed_duration_since(prev_ts);
            hops[i].delay_seconds = Some(delta.num_seconds() as i32);
        }
    }

    hops
}

/// Parse a single raw Received: header value.
fn parse_single_received(raw: &str, hop_index: i32) -> ReceivedHop {
    let mut hop = ReceivedHop {
        hop_index,
        from_host: None,
        from_ip: None,
        by_host: None,
        by_ip: None,
        with_protocol: None,
        timestamp: None,
        delay_seconds: None,
        raw_value: raw.to_string(),
    };

    // Extract "from X (Y)" — host and optional IP in parens
    if let Some(from_part) = extract_clause(raw, "from ", &["by ", "with ", ";"]) {
        let (host, ip) = parse_host_ip_clause(from_part);
        hop.from_host = host;
        hop.from_ip = ip;
    }

    // Extract "by X"
    if let Some(by_part) = extract_clause(raw, "by ", &["with ", "for ", ";"]) {
        let token = by_part
            .split_whitespace()
            .next()
            .unwrap_or("")
            .to_string();
        if !token.is_empty() {
            hop.by_host = Some(token);
        }
    }

    // Extract "with PROTOCOL"
    if let Some(with_part) = extract_clause(raw, "with ", &["for ", "id ", ";"]) {
        let token = with_part
            .split_whitespace()
            .next()
            .unwrap_or("")
            .to_uppercase();
        if !token.is_empty() {
            hop.with_protocol = Some(token);
        }
    }

    // Extract timestamp after the last semicolon
    if let Some(semi_pos) = raw.rfind(';') {
        let date_str = raw[semi_pos + 1..].trim();
        hop.timestamp = parse_email_date(date_str);
    }

    hop
}

/// Extract a clause starting with `keyword` and ending before any of `stops`.
fn extract_clause<'a>(
    text: &'a str,
    keyword: &str,
    stops: &[&str],
) -> Option<&'a str> {
    let lower = text.to_lowercase();
    let start = lower.find(keyword)? + keyword.len();
    let slice = &text[start..];
    let lower_slice = &lower[start..];

    let end = stops
        .iter()
        .filter_map(|stop| lower_slice.find(stop))
        .min()
        .unwrap_or(slice.len());

    Some(slice[..end].trim())
}

/// Parse "hostname (IP)" or just "hostname" or just "(IP)".
fn parse_host_ip_clause(clause: &str) -> (Option<String>, Option<IpAddr>) {
    let mut host: Option<String> = None;
    let mut ip: Option<IpAddr> = None;

    if let (Some(open), Some(close)) = (clause.find('('), clause.find(')')) {
        if close > open {
            let inside = clause[open + 1..close].trim().to_string();

            // May be "hostname [IP]" or just "IP"
            if let (Some(bracket_open), Some(bracket_close)) =
                (inside.find('['), inside.find(']'))
            {
                if bracket_close > bracket_open {
                    let ip_str = &inside[bracket_open + 1..bracket_close];
                    ip = ip_str.parse().ok();
                }
                let leading = inside.split_whitespace().next().unwrap_or("");
                if !leading.is_empty() && !leading.starts_with('[') {
                    host = Some(leading.to_string());
                }
            } else if let Ok(parsed) = inside.parse::<IpAddr>() {
                ip = Some(parsed);
            } else if !inside.is_empty() {
                host = Some(inside.clone());
            }

            // Host may also be the bare hostname before the opening paren
            let before = clause[..open].trim();
            if !before.is_empty() {
                host = Some(before.to_string());
            }
        }
    } else {
        // No parens — first token is host
        let token = clause.split_whitespace().next().unwrap_or("");
        if !token.is_empty() {
            host = Some(token.to_string());
        }
    }

    (host, ip)
}

/// Parse a date string from a Received: header.
/// Tries multiple common formats using chrono.
fn parse_email_date(s: &str) -> Option<DateTime<Utc>> {
    // Remove weekday prefix if present (e.g. "Mon, 01 Jan 2024 ...")
    let s = s.trim();
    let s = if let Some(comma_pos) = s.find(',') {
        s[comma_pos + 1..].trim()
    } else {
        s
    };

    // Try RFC 2822 format
    if let Ok(dt) = chrono::DateTime::parse_from_rfc2822(s) {
        return Some(dt.with_timezone(&Utc));
    }

    // Try with explicit formats
    let formats = [
        "%d %b %Y %H:%M:%S %z",
        "%d %b %Y %H:%M:%S %Z",
        "%d %b %Y %H:%M %z",
    ];
    for fmt in &formats {
        if let Ok(dt) = chrono::DateTime::parse_from_str(s, fmt) {
            return Some(dt.with_timezone(&Utc));
        }
    }

    None
}
