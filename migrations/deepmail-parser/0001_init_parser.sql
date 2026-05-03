CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── PARSED EMAILS ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS parsed_emails (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id            UUID        NOT NULL,
  tenant_id           UUID        NOT NULL,
  subject             TEXT,
  from_address        TEXT,
  from_display_name   TEXT,
  to_addresses        TEXT[]      NOT NULL DEFAULT '{}',
  cc_addresses        TEXT[]      NOT NULL DEFAULT '{}',
  bcc_addresses       TEXT[]      NOT NULL DEFAULT '{}',
  reply_to            TEXT,
  return_path         TEXT,
  message_id          TEXT,
  in_reply_to         TEXT,
  references_header   TEXT[]      NOT NULL DEFAULT '{}',
  date_header         TIMESTAMPTZ,
  x_mailer            TEXT,
  x_originating_ip    INET,
  body_plain          TEXT,
  body_html           TEXT,
  body_encoding       TEXT,
  charset             TEXT,
  language            TEXT,
  has_attachments     BOOLEAN     NOT NULL DEFAULT false,
  attachment_count    INTEGER     NOT NULL DEFAULT 0,
  mime_structure      JSONB       NOT NULL DEFAULT '{}',
  raw_headers_s3_key  TEXT,
  parse_error         TEXT,
  parsed_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT parsed_emails_email_id_key UNIQUE (email_id)
);

-- ── EMAIL HEADERS ────────────────────────────────────────────────
-- Every header as an individual row for queryability.
-- header_name is always lowercased.
CREATE TABLE IF NOT EXISTS email_headers (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id     UUID        NOT NULL,
  header_name  TEXT        NOT NULL,
  header_value TEXT        NOT NULL,
  position     INTEGER     NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── RECEIVED HOPS ────────────────────────────────────────────────
-- Each Received: header parsed into structured fields.
-- hop_index=0 is the innermost hop (closest to sender).
CREATE TABLE IF NOT EXISTS received_hops (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id        UUID        NOT NULL,
  hop_index       INTEGER     NOT NULL,
  from_host       TEXT,
  from_ip         INET,
  by_host         TEXT,
  by_ip           INET,
  with_protocol   TEXT,
  timestamp       TIMESTAMPTZ,
  delay_seconds   INTEGER,
  raw_value       TEXT        NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT received_hops_unique UNIQUE (email_id, hop_index)
);

-- ── ATTACHMENTS ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS attachments (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id             UUID        NOT NULL,
  tenant_id            UUID        NOT NULL,
  filename             TEXT        NOT NULL,
  content_type         TEXT        NOT NULL,
  content_disposition  TEXT,
  size_bytes           BIGINT      NOT NULL,
  sha256_hash          TEXT        NOT NULL,
  md5_hash             TEXT        NOT NULL,
  entropy              REAL,
  is_inline            BOOLEAN     NOT NULL DEFAULT false,
  is_encrypted         BOOLEAN     NOT NULL DEFAULT false,
  s3_bucket            TEXT        NOT NULL,
  s3_key               TEXT        NOT NULL,
  encoding             TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── INDEXES ───────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_parsed_email_id
  ON parsed_emails(email_id);

CREATE INDEX IF NOT EXISTS idx_parsed_tenant
  ON parsed_emails(tenant_id, parsed_at DESC);

CREATE INDEX IF NOT EXISTS idx_parsed_from
  ON parsed_emails(from_address);

CREATE INDEX IF NOT EXISTS idx_parsed_message_id
  ON parsed_emails(message_id);

CREATE INDEX IF NOT EXISTS idx_headers_email
  ON email_headers(email_id);

CREATE INDEX IF NOT EXISTS idx_headers_name
  ON email_headers(header_name);

CREATE INDEX IF NOT EXISTS idx_hops_email
  ON received_hops(email_id, hop_index);

CREATE INDEX IF NOT EXISTS idx_hops_from_ip
  ON received_hops(from_ip);

CREATE INDEX IF NOT EXISTS idx_attachments_email
  ON attachments(email_id);

CREATE INDEX IF NOT EXISTS idx_attachments_sha256
  ON attachments(sha256_hash);

CREATE INDEX IF NOT EXISTS idx_attachments_tenant
  ON attachments(tenant_id);
