# `deepmail-header`

Header-forensics service. Reads parsed-email facts from the
`deepmail_parser` DB, runs eight checks, persists verdicts, and
forwards the result to `deepmail.events.results` for downstream
scoring / graph / report.

## Checks

| # | Name | Severity ceiling | Risk weight (max) |
| --- | --- | --- | --- |
| 1 | `spf_check` | High | 0.80 |
| 2 | `dkim_check` | High | 0.75 |
| 3 | `dmarc_check` | High | 0.75 |
| 4 | `return_path_mismatch` | High | 0.70 |
| 5 | `reply_to_mismatch` | High | 0.65 |
| 6 | `message_id_analysis` | High* | 0.60 |
| 7 | `x_mailer_fingerprint` | Critical | 1.00 |
| 8 | `time_anomaly_check` | High | 0.60 |

\* Message-ID hits `High` only when the right-hand side is an IP literal.

`overall_risk_score = sum(failed_check.risk_weight) / 5.7` (clamped 0–1).

`sender_spoofing_likely = true` if any of: SPF fail/softfail, DKIM fail,
DMARC fail, Return-Path mismatch, Reply-To mismatch.

## DNS fallbacks

If `Authentication-Results` doesn't carry an SPF or DMARC verdict the
service queries DNS:

- SPF: TXT at the apex domain (RFC 7208 — RFC says apex, not `_spf.`)
- DMARC: TXT at `_dmarc.{domain}.`

Each query writes one row into `dns_lookups`. If headers already
carried results, no DNS rows are written.

## Pipeline

1. Decode `JobEnvelope` (with legacy fallback for older publishers).
2. Read parsed-email facts from `deepmail_parser` (read-only pool).
3. Run all 8 checks (pure functions, no I/O).
4. Run DNS fallbacks if needed.
5. Compute `sender_spoofing_likely` + `overall_risk_score`.
6. Persist atomically to `header_analyses` + `header_findings` +
   `time_anomalies` + `dns_lookups` (delete-then-insert for idempotency).
7. Forward `JobEnvelope` (with `analysis_id`, `overall_risk_score`,
   `sender_spoofing_likely` filled in) to `deepmail.events.results`.

NATS handling:
- Push consumer, durable name `header-consumer`, ack explicit, ack wait
  30s, max_deliver 5.
- Deliver subject defaults to `_INBOX.deepmail.header` (must NOT fall
  inside the `deepmail.>` stream filter, or JetStream rejects with
  "deliver subject forms a cycle").
- Recoverable error → NAK 30s. Permanent → ack to discard.
- Honours a shutdown signal.

## Consumer of

`deepmail.jobs.analysis`

## Producer of

`deepmail.events.results`

## Side endpoints

| Port | Path | Purpose |
| --- | --- | --- |
| `9091` (default, `HEALTH_ADDR`) | `/healthz` | Liveness |
| `9091` | `/readyz` | 200 only if `SELECT 1` against the header DB succeeds |

## DB tables (deepmail_header)

- `header_analyses` — one row per email (UNIQUE on email_id)
- `header_findings` — one row per check (cascade-deleted with parent)
- `time_anomalies` — one row per email
- `dns_lookups` — one row per DNS query (none if headers are complete)
- `mta_fingerprints` — table created, not yet populated

## Env vars

Required:

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | `postgres://.../deepmail_header` |
| `PARSER_DATABASE_URL` | `postgres://.../deepmail_parser` (read-only) |
| `NATS_URL` | `nats://host:4222` |

Optional:

| Name | Default |
| --- | --- |
| `BIND_ADDR` | `0.0.0.0:0` |
| `SERVICE_NAME` | `deepmail-header` |
| `NATS_DELIVER_SUBJECT` | `_INBOX.deepmail.header` |
| `NATS_DURABLE_NAME` | `header-consumer` |
| `HEALTH_ADDR` | `0.0.0.0:9091` |
| `DB_MAX_CONNECTIONS` | `20` |
| `DB_MIN_CONNECTIONS` | `2` |
| `PARSER_DB_MAX_CONNECTIONS` | `10` |
| `PARSER_DB_MIN_CONNECTIONS` | `1` |

## Run locally

```bash
export DATABASE_URL="postgres://deepmail:deepmailpw@localhost:5432/deepmail_header"
export PARSER_DATABASE_URL="postgres://deepmail:deepmailpw@localhost:5432/deepmail_parser"
export NATS_URL="nats://localhost:4222"

cargo run -p deepmail-header
```

## sqlx prepare

```bash
cd crates/deepmail-header
DATABASE_URL=postgres://...deepmail_header cargo sqlx prepare
```

Parser-DB queries use the runtime `query_as` API (not the macro), so
only the header DB needs to be reachable for `prepare`.
