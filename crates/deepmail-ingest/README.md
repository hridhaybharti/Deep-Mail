# `deepmail-ingest`

HTTP gateway for the DeepMail platform. Accepts authenticated multipart
uploads, validates them, quarantines the bytes in S3/MinIO, and kicks
off the analysis pipeline by publishing to NATS.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/upload` | multipart/form-data upload (JWT-protected) |
| `GET` | `/health` | liveness probe (always 200) |
| `GET` | `/api/v1/health` | same as above (frontend convenience) |

## Upload flow

1. Verify JWT (RS256, `JWT_PUBLIC_KEY_PEM`).
2. Stream the `file` multipart field, enforcing `MAX_UPLOAD_SIZE_MB`.
3. Run the 5-step validation pipeline
   ([`validation.rs`](src/validation.rs)):
   `extension → size → magic_bytes → path_traversal → mime_type`.
4. SHA-256 + MD5 over the bytes (`spawn_blocking`).
5. Insert `emails` row → `file_validations` rows → `job_progress` (16
   stages, all `pending`).
6. PUT to S3 at `quarantine/{tenant_id}/{quarantine_name}` with
   metadata.
7. Publish `JobEnvelope` to `deepmail.jobs.ingest`
   (`Nats-Msg-Id: {trace_id}` for dedup).
8. Stamp `emails.nats_message_id` with the JetStream sequence.

Validation failure → `emails.status = 'rejected'`, the validation steps
that ran are persisted, and the response is 400 with the failed step
detailed.

S3 or NATS failure after the email row exists → `emails.status =
'failed'`, response is 500.

## Producer of

`deepmail.jobs.ingest` — `JobEnvelope` carrying `s3_bucket`, `s3_key`,
`sha256`, `quarantine_name`, `original_filename`, `file_size_bytes`,
`user_id`. Consumed by [`deepmail-parser`](../deepmail-parser).

## DB tables (deepmail_ingest)

- `emails` — one row per upload (incl. rejected)
- `file_validations` — one row per validation step that ran
- `job_progress` — one row per pipeline stage (16 per email)

## Env vars

Required:

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | `postgres://user:pw@host/deepmail_ingest` |
| `NATS_URL` | `nats://host:4222` |
| `S3_ENDPOINT` | `http://minio:9000` (MinIO) or `https://s3.amazonaws.com` |
| `S3_BUCKET` | quarantine bucket name |
| `S3_ACCESS_KEY` | |
| `S3_SECRET_KEY` | |
| `JWT_PUBLIC_KEY_PEM` | full PEM-encoded RSA public key |

Optional (with defaults):

| Name | Default |
| --- | --- |
| `S3_REGION` | `us-east-1` |
| `S3_FORCE_PATH_STYLE` | `true` (required for MinIO) |
| `MAX_UPLOAD_SIZE_MB` | `25` |
| `BIND_ADDR` | `0.0.0.0:8080` |
| `SERVICE_NAME` | `deepmail-ingest` |
| `DB_MAX_CONNECTIONS` | `20` |
| `DB_MIN_CONNECTIONS` | `2` |

## Run locally

```bash
export DATABASE_URL="postgres://deepmail:deepmailpw@localhost:5432/deepmail_ingest"
export NATS_URL="nats://localhost:4222"
export S3_ENDPOINT="http://localhost:9000"
export S3_BUCKET="quarantine"
export S3_ACCESS_KEY="minioadmin"
export S3_SECRET_KEY="minioadmin"
export JWT_PUBLIC_KEY_PEM="$(cat dev-pubkey.pem)"

cargo run -p deepmail-ingest
# → 0.0.0.0:8080
```

Then upload via `examples/upload.sh` (see top-level `examples/README.md`).

## What's not done yet

- Tenant validation (`deepmail-tenant` gRPC call) — JWT is verified but
  the tenant_id isn't checked against an active-tenant table.
- Per-tenant rate limiting.
- AV scan pre-S3.
- Vault-backed secrets.

See the deviation report in chat history for the full backlog.
