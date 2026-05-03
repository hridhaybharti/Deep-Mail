//! Database access layer.
//!
//! `parser_reader` reads from the deepmail_parser DB via a read-only pool;
//! queries here use the runtime `query_as`/`query` helpers (NOT the macro)
//! so a single `cargo sqlx prepare` run against the deepmail_header DB can
//! validate the rest of the crate without needing access to deepmail_parser.
//!
//! `header_analysis` writes into the deepmail_header DB and uses the
//! `sqlx::query!` macro everywhere — those queries are validated at compile
//! time.

pub mod cleanup;
pub mod header_analysis;
pub mod parser_reader;
