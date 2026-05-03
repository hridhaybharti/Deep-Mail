//! Shannon entropy calculation for attachment bytes.
//!
//! Result is in the range 0.0 (all same byte) to 8.0 (random/encrypted).
//! High entropy (> 7.0) often indicates packed or encrypted content.

/// Compute Shannon entropy of a byte slice.
/// CPU-bound — caller should use spawn_blocking for large payloads.
pub fn shannon_entropy(data: &[u8]) -> f64 {
    if data.is_empty() {
        return 0.0;
    }

    let mut counts = [0u64; 256];
    for &byte in data {
        counts[byte as usize] += 1;
    }

    let len = data.len() as f64;

    counts.iter().fold(0.0f64, |acc, &count| {
        if count == 0 {
            acc
        } else {
            let p = count as f64 / len;
            acc - p * p.log2()
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_entropy_all_same() {
        let data = vec![0xABu8; 1000];
        assert!(shannon_entropy(&data) < 0.001);
    }

    #[test]
    fn max_entropy_uniform() {
        // All 256 byte values equally represented
        let data: Vec<u8> = (0u8..=255).collect();
        let e = shannon_entropy(&data);
        assert!((e - 8.0).abs() < 0.001, "expected ~8.0, got {e}");
    }

    #[test]
    fn empty_is_zero() {
        assert_eq!(shannon_entropy(&[]), 0.0);
    }
}
