//! DNS lookups for SPF / DMARC fallbacks.
//!
//! Uses hickory-resolver 0.24's TokioAsyncResolver. NXDOMAIN and "no records
//! found" map to an empty `Vec`, not an error — only network / config errors
//! propagate as `AppError::Dns`.

use hickory_resolver::{
    config::{ResolverConfig, ResolverOpts},
    error::ResolveErrorKind,
    TokioAsyncResolver,
};

use crate::error::AppError;

/// One TXT-lookup outcome that the caller persists into the dns_lookups table.
#[derive(Debug, Clone)]
pub struct DnsLookupRecord {
    pub query_name: String,
    pub query_type: &'static str,
    pub response_data: Vec<String>,
    pub success: bool,
    pub error_message: Option<String>,
}

/// Build a TokioAsyncResolver using the system's DNS configuration when
/// available, falling back to Cloudflare 1.1.1.1 / Google 8.8.8.8.
pub fn build_resolver() -> TokioAsyncResolver {
    match TokioAsyncResolver::tokio_from_system_conf() {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(
                error = %e,
                "system DNS config unavailable — falling back to Cloudflare/Google resolvers"
            );
            TokioAsyncResolver::tokio(
                ResolverConfig::cloudflare(),
                ResolverOpts::default(),
            )
        }
    }
}

/// Look up TXT records intended to expose an SPF policy.
///
/// SPF records by RFC 7208 live at the apex of the email-from domain
/// (e.g. `example.com.`), not at any `_spf.` subdomain. We query the
/// apex and filter for `v=spf1` records.
pub async fn lookup_spf_txt(
    resolver: &TokioAsyncResolver,
    domain: &str,
) -> Result<DnsLookupRecord, AppError> {
    let normalized = normalize_domain(domain);
    let query_name = normalized.clone();
    let raw = txt_lookup(resolver, &query_name).await;

    let record = match raw {
        Ok(records) => {
            // Keep only v=spf1 records to mirror real receiver behaviour.
            let filtered: Vec<String> = records
                .into_iter()
                .filter(|r| r.to_ascii_lowercase().starts_with("v=spf1"))
                .collect();
            DnsLookupRecord {
                query_name,
                query_type: "TXT",
                success: !filtered.is_empty(),
                response_data: filtered,
                error_message: None,
            }
        }
        Err(LookupErr::NotFound) => DnsLookupRecord {
            query_name,
            query_type: "TXT",
            response_data: Vec::new(),
            success: false,
            error_message: Some("NXDOMAIN or no TXT records".to_string()),
        },
        Err(LookupErr::Other(e)) => return Err(AppError::Dns(e)),
    };

    Ok(record)
}

/// Look up DMARC TXT records at `_dmarc.{domain}.` per RFC 7489.
pub async fn lookup_dmarc_txt(
    resolver: &TokioAsyncResolver,
    domain: &str,
) -> Result<DnsLookupRecord, AppError> {
    let apex = normalize_domain(domain);
    let trimmed = apex.trim_end_matches('.');
    let query_name = format!("_dmarc.{trimmed}.");

    let raw = txt_lookup(resolver, &query_name).await;

    let record = match raw {
        Ok(records) => {
            let filtered: Vec<String> = records
                .into_iter()
                .filter(|r| r.to_ascii_lowercase().starts_with("v=dmarc1"))
                .collect();
            DnsLookupRecord {
                query_name,
                query_type: "TXT",
                success: !filtered.is_empty(),
                response_data: filtered,
                error_message: None,
            }
        }
        Err(LookupErr::NotFound) => DnsLookupRecord {
            query_name,
            query_type: "TXT",
            response_data: Vec::new(),
            success: false,
            error_message: Some("NXDOMAIN or no TXT records".to_string()),
        },
        Err(LookupErr::Other(e)) => return Err(AppError::Dns(e)),
    };

    Ok(record)
}

enum LookupErr {
    NotFound,
    Other(String),
}

async fn txt_lookup(
    resolver: &TokioAsyncResolver,
    name: &str,
) -> Result<Vec<String>, LookupErr> {
    match resolver.txt_lookup(name).await {
        Ok(lookup) => Ok(lookup.iter().map(|t| t.to_string()).collect()),
        Err(e) => match e.kind() {
            ResolveErrorKind::NoRecordsFound { .. } => Err(LookupErr::NotFound),
            _ => Err(LookupErr::Other(e.to_string())),
        },
    }
}

/// Lowercase, strip surrounding angle brackets, ensure trailing dot.
fn normalize_domain(domain: &str) -> String {
    let cleaned = domain
        .trim()
        .trim_start_matches('<')
        .trim_end_matches('>')
        .trim()
        .to_ascii_lowercase();
    if cleaned.ends_with('.') {
        cleaned
    } else {
        format!("{cleaned}.")
    }
}
