//! Retry-with-exponential-backoff helper for service start-up.
//!
//! Containers are routinely scheduled before their dependencies (Postgres,
//! NATS, MinIO) are reachable. Crashing on the first failure makes the
//! orchestrator restart-loop the pod for tens of seconds; retrying with
//! a small backoff lets boot complete the moment dependencies come up.
//!
//! Usage:
//!
//! ```rust,ignore
//! use deepmail_common::retry::{retry_with_backoff, RetryPolicy};
//!
//! let pool = retry_with_backoff(
//!     "postgres connect",
//!     RetryPolicy::default(),
//!     || async { sqlx::PgPool::connect(&url).await },
//! ).await?;
//! ```

use std::{future::Future, time::Duration};

/// Tunable parameters for [`retry_with_backoff`].
#[derive(Debug, Clone, Copy)]
pub struct RetryPolicy {
    /// Maximum number of attempts (initial + retries).
    pub max_attempts: u32,
    /// First inter-attempt delay.
    pub initial_delay: Duration,
    /// Cap each delay at this much (defends against tiny `max_attempts`
    /// blowing past the wall-clock budget).
    pub max_delay: Duration,
    /// Multiplier applied to each successive delay.
    pub multiplier: f32,
}

impl Default for RetryPolicy {
    /// Sensible defaults for service-boot dependency probes:
    /// 10 attempts, 500ms → 1s → 2s → 4s → 8s (capped at 10s).
    /// Total wall-clock at full exhaust ≈ 60 s.
    fn default() -> Self {
        Self {
            max_attempts: 10,
            initial_delay: Duration::from_millis(500),
            max_delay: Duration::from_secs(10),
            multiplier: 2.0,
        }
    }
}

/// Run `op` up to `policy.max_attempts` times, sleeping with exponential
/// backoff between failures. Returns the first `Ok` or the last `Err`.
///
/// `label` is included in trace events so logs distinguish "postgres connect"
/// from "nats connect" without the caller having to wrap each Result.
pub async fn retry_with_backoff<F, Fut, T, E>(
    label: &str,
    policy: RetryPolicy,
    mut op: F,
) -> Result<T, E>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, E>>,
    E: std::fmt::Display,
{
    let mut delay = policy.initial_delay;
    let mut attempt: u32 = 0;
    loop {
        attempt += 1;
        match op().await {
            Ok(value) => {
                if attempt > 1 {
                    tracing::info!(
                        operation = label,
                        attempt,
                        "succeeded after retries"
                    );
                }
                return Ok(value);
            }
            Err(e) if attempt >= policy.max_attempts => {
                tracing::error!(
                    operation = label,
                    attempt,
                    error = %e,
                    "exhausted retries"
                );
                return Err(e);
            }
            Err(e) => {
                tracing::warn!(
                    operation = label,
                    attempt,
                    next_delay_ms = delay.as_millis() as u64,
                    error = %e,
                    "transient failure, retrying"
                );
                tokio::time::sleep(delay).await;
                let next_ms = (delay.as_millis() as f32 * policy.multiplier) as u64;
                delay = Duration::from_millis(next_ms).min(policy.max_delay);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Arc;

    #[tokio::test]
    async fn succeeds_first_try() {
        let counter = Arc::new(AtomicU32::new(0));
        let c = Arc::clone(&counter);
        let r: Result<i32, &'static str> = retry_with_backoff(
            "test",
            RetryPolicy {
                max_attempts: 5,
                initial_delay: Duration::from_millis(1),
                max_delay: Duration::from_millis(10),
                multiplier: 2.0,
            },
            || {
                let c = Arc::clone(&c);
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    Ok(42)
                }
            },
        )
        .await;
        assert_eq!(r, Ok(42));
        assert_eq!(counter.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn retries_then_succeeds() {
        let counter = Arc::new(AtomicU32::new(0));
        let c = Arc::clone(&counter);
        let r: Result<i32, &'static str> = retry_with_backoff(
            "test",
            RetryPolicy {
                max_attempts: 5,
                initial_delay: Duration::from_millis(1),
                max_delay: Duration::from_millis(10),
                multiplier: 2.0,
            },
            || {
                let c = Arc::clone(&c);
                async move {
                    let n = c.fetch_add(1, Ordering::SeqCst);
                    if n < 2 {
                        Err("not yet")
                    } else {
                        Ok(99)
                    }
                }
            },
        )
        .await;
        assert_eq!(r, Ok(99));
        assert_eq!(counter.load(Ordering::SeqCst), 3);
    }

    #[tokio::test]
    async fn exhausts_and_errors() {
        let r: Result<(), &'static str> = retry_with_backoff(
            "test",
            RetryPolicy {
                max_attempts: 3,
                initial_delay: Duration::from_millis(1),
                max_delay: Duration::from_millis(2),
                multiplier: 2.0,
            },
            || async { Err::<(), _>("nope") },
        )
        .await;
        assert_eq!(r, Err("nope"));
    }
}
