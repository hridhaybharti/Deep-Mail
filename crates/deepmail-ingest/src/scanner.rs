//! File content scanning stub.
//!
//! Currently detects the EICAR antivirus test string. The interface is stable
//! for a real clamd TCP integration when ClamAV is available in the deployment.

use bytes::Bytes;

/// Result of scanning a file's bytes.
pub enum ScanOutcome {
    /// File is clean — processing can continue.
    Clean,
    /// File matched a known malware signature.
    Infected {
        /// Name of the matched signature (e.g. `"EICAR-Test-File"`).
        signature: String,
    },
}

/// Scan `bytes` for known malware.
///
/// Synchronous; runs inline in the upload hot path. Replace the body with
/// a real clamd TCP call (`clamav-client`) once ClamAV is available.
pub fn scan_bytes(bytes: &Bytes) -> ScanOutcome {
    // EICAR standard antivirus test file prefix (backslash is a literal byte).
    const EICAR: &[u8] = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR";
    if bytes.windows(EICAR.len()).any(|w| w == EICAR) {
        return ScanOutcome::Infected {
            signature: "EICAR-Test-File".to_string(),
        };
    }
    ScanOutcome::Clean
}
