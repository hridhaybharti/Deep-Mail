# `deepmail-parser`

RFC 5322 / MIME parsing service. NATS-driven, no HTTP business
endpoints (just a side health-probe server).

## Pipeline

For each `JobEnvelope` on `deepmail.jobs.ingest`:

1. **Idempotency** — wipe any prior rows for `email_id` across
   `parsed_emails`, `email_headers`, `received_hops`, `attachments`
   (in one tx) so re-deliveries don't trip `UNIQUE(email_id)`.
2. **S3 fetch** — pull raw bytes from `s3_bucket / s3_key`.
3. **Parse** — `mail_parser::MessageParser::default().parse(&bytes)`.
4. **Extract** — headers (raw bytes preserved), Received hops, body
   text/HTML, address fields, X-Mailer, X-Originating-IP.
5. **Attachments** — for each: SHA-256 + MD5 + Shannon entropy
   (`spawn_blocking`), upload to S3 at
   `attachments/{tenant_id}/{email_id}/{uuid}_{filename}`, insert row.
6. **Persist** — `parsed_emails` + bulk `email_headers` +
   `received_hops` rows.
7. **Publish** — forwarded `JobEnvelope` to `deepmail.jobs.analysis`
   with `parsed_email_id`, `attachment_ids`, `hop_count` filled in.
8. **Update** ingest's `job_progress` row for stage='parse'.

NATS handling:
- Pull consumer, durable name `parser-consumer`, ack policy explicit,
  ack wait 60s, max_deliver 5.
- Recoverable error → NAK with 30s delay.
- Permanent error (mail-parser returned None) → ack to discard.
- Honours a shutdown signal: stops pulling, drains in-flight tasks via
  semaphore.

## Consumer of

`deepmail.jobs.ingest`

## Producer of

`deepmail.jobs.analysis` — consumed by [`deepmail-header`](../deepmail-header).

## Side endpoints

| Port | Path | Purpose |
| --- | --- | --- |
| `9090` (default, `HEALTH_ADDR`) | `/healthz` | Liveness — always 200 |
| `9090` | `/readyz` | Returns 200 only if `SELECT 1` against the parser DB succeeds |

## DB tables (deepmail_parser)

- `parsed_emails` — one row per email (UNIQUE on email_id)
- `email_headers` — one row per raw header (with `position`)
- `received_hops` — one row per `Received:` (innermost = hop_index 0)
- `attachments` — one row per MIME attachment (incl. inline)

## Env vars

Required:

| Name | Purpose |
| --- | --- |
| `DEEPMAIL_PARSER_DATABASE_URL` | `postgres://.../deepmail_parser` |
| `DEEPMAIL_PARSER_INGEST_DATABASE_URL` | `postgres://.../deepmail_ingest` (read+write for `job_progress`) |
| `DEEPMAIL_PARSER_NATS_URL` | `nats://host:4222` |
| `DEEPMAIL_PARSER_S3_ENDPOINT` | |
| `DEEPMAIL_PARSER_S3_QUARANTINE_BUCKET` | bucket holding ingest-quarantined bytes |
| `DEEPMAIL_PARSER_S3_ATTACHMENTS_BUCKET` | bucket for extracted attachments |
| `DEEPMAIL_PARSER_S3_ACCESS_KEY_ID` | |
| `DEEPMAIL_PARSER_S3_SECRET_ACCESS_KEY` | |

Optional:

| Name | Default |
| --- | --- |
| `DEEPMAIL_PARSER_S3_REGION` | `us-east-1` |
| `DEEPMAIL_PARSER_S3_FORCE_PATH_STYLE` | `true` |
| `DEEPMAIL_PARSER_CONCURRENCY` | `8` (max in-flight messages) |
| `DEEPMAIL_PARSER_HEALTH_ADDR` | `0.0.0.0:9090` |
| `DEEPMAIL_PARSER_DB_MAX_CONNECTIONS` | `20` |
| `DEEPMAIL_PARSER_DB_MIN_CONNECTIONS` | `2` |

## Run locally

```bash
export DEEPMAIL_PARSER_DATABASE_URL="postgres://deepmail:deepmailpw@localhost:5432/deepmail_parser"
export DEEPMAIL_PARSER_INGEST_DATABASE_URL="postgres://deepmail:deepmailpw@localhost:5432/deepmail_ingest"
export DEEPMAIL_PARSER_NATS_URL="nats://localhost:4222"
export DEEPMAIL_PARSER_S3_ENDPOINT="http://localhost:9000"
export DEEPMAIL_PARSER_S3_QUARANTINE_BUCKET="quarantine"
export DEEPMAIL_PARSER_S3_ATTACHMENTS_BUCKET="attachments"
export DEEPMAIL_PARSER_S3_ACCESS_KEY_ID="minioadmin"
export DEEPMAIL_PARSER_S3_SECRET_ACCESS_KEY="minioadmin"

cargo run -p deepmail-parser
```

## sqlx prepare

```bash
cd crates/deepmail-parser
DATABASE_URL=postgres://...deepmail_parser cargo sqlx prepare
DATABASE_URL=postgres://...deepmail_ingest cargo sqlx prepare  # adds to .sqlx/
```

(Two passes because the `update_job_progress` query targets the ingest DB.)
