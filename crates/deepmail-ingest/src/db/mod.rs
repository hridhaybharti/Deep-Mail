//! Database access for deepmail-ingest.
//!
//! All queries use the `sqlx::query!` macro for compile-time checked SQL.
//! Run `cargo sqlx prepare` against `DATABASE_URL=...deepmail_ingest`
//! to refresh the offline cache after editing.

pub mod emails;
pub mod job_progress;
pub mod validations;
