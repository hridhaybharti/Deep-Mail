//! Header forensic checks.
//!
//! Every check function is pure: it reads from the parsed-email facts and
//! the headers/hops slices and returns a structured outcome plus a
//! `CheckResult` row that the pipeline persists to `header_findings`.
//!
//! Risk weights are exactly as the spec mandates; the running total
//! `total_possible_weight = 0.8 + 0.75 + 0.75 + 0.7 + 0.65 + 0.45 + 1.0 + 0.6
//!                        = 5.7` is enforced in `pipeline.rs`.

pub mod dkim;
pub mod dmarc;
pub mod message_id;
pub mod reply_to;
pub mod return_path;
pub mod spf;
pub mod time_anomaly;
pub mod types;
pub mod x_mailer;

/// Sum of every check's maximum risk weight. See module docs.
///
///   spf:           0.80
///   dkim:          0.75
///   dmarc:         0.75
///   return_path:   0.70
///   reply_to:      0.65
///   message_id:    0.45
///   x_mailer:      1.00
///   time_anomaly:  0.60
pub const TOTAL_POSSIBLE_WEIGHT: f32 = 5.7;
