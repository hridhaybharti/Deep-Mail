CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── HEADER ANALYSES ──────────────────────────────────────────────
-- One row per parsed email. All structured forensic verdicts derived
-- from header inspection live here. Findings (one per check) live in
-- header_findings.
CREATE TABLE IF NOT EXISTS header_analyses (
  id                       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id                 UUID        NOT NULL,
  tenant_id                UUID        NOT NULL,

  -- SPF (CHECK 1)
  spf_result               TEXT,
  spf_domain               TEXT,
  spf_sender_ip            INET,

  -- DKIM (CHECK 2)
  dkim_result              TEXT,
  dkim_domain              TEXT,
  dkim_selector            TEXT,

  -- DMARC (CHECK 3)
  dmarc_result             TEXT,
  dmarc_policy             TEXT,

  -- CHECK 4 / 5 / 6
  return_path_mismatch     BOOLEAN     NOT NULL DEFAULT false,
  reply_to_mismatch        BOOLEAN     NOT NULL DEFAULT false,
  message_id_present       BOOLEAN     NOT NULL DEFAULT false,
  message_id_domain_match  BOOLEAN     NOT NULL DEFAULT false,

  -- CHECK 7
  x_mailer_kit             TEXT,

  -- CHECK 9
  sender_spoofing_likely   BOOLEAN     NOT NULL DEFAULT false,

  -- Aggregate
  overall_risk_score       REAL        NOT NULL DEFAULT 0.0,

  analyzed_at              TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT header_analyses_email_id_key UNIQUE (email_id)
);

-- ── HEADER FINDINGS ──────────────────────────────────────────────
-- One row per CheckResult. Severity is the canonical lower-case form.
CREATE TABLE IF NOT EXISTS header_findings (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id  UUID        NOT NULL REFERENCES header_analyses(id) ON DELETE CASCADE,
  email_id     UUID        NOT NULL,
  check_name   TEXT        NOT NULL,
  severity     TEXT        NOT NULL,
  passed       BOOLEAN     NOT NULL,
  evidence     TEXT        NOT NULL,
  raw_value    TEXT,
  risk_weight  REAL        NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT header_findings_severity_check CHECK (
    severity IN ('info','low','medium','high','critical')
  )
);

-- ── TIME ANOMALIES ───────────────────────────────────────────────
-- One row per email. Always written even if no anomalies were found.
CREATE TABLE IF NOT EXISTS time_anomalies (
  id                       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id                 UUID        NOT NULL,
  date_header_value        TIMESTAMPTZ,
  earliest_hop_timestamp   TIMESTAMPTZ,
  max_hop_delay_seconds    INTEGER,
  future_dated             BOOLEAN     NOT NULL DEFAULT false,
  date_predates_received   BOOLEAN     NOT NULL DEFAULT false,
  suspicious_delay         BOOLEAN     NOT NULL DEFAULT false,
  timezone_anomaly         BOOLEAN     NOT NULL DEFAULT false,
  raw_date_header          TEXT,
  raw_timezone_offset      TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT time_anomalies_email_id_key UNIQUE (email_id)
);

-- ── DNS LOOKUPS ──────────────────────────────────────────────────
-- One row per query made (only when Authentication-Results is missing
-- the corresponding result, see CHECK 1/3 + dns module).
CREATE TABLE IF NOT EXISTS dns_lookups (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id        UUID        NOT NULL,
  query_name      TEXT        NOT NULL,
  query_type      TEXT        NOT NULL,
  response_data   TEXT[]      NOT NULL DEFAULT '{}',
  success         BOOLEAN     NOT NULL,
  error_message   TEXT,
  queried_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── MTA FINGERPRINTS ─────────────────────────────────────────────
-- Per-hop MTA software classification. Populated by future header
-- forensic upgrades; the table is created upfront so downstream
-- queries don't break.
CREATE TABLE IF NOT EXISTS mta_fingerprints (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id            UUID        NOT NULL,
  hop_index           INTEGER     NOT NULL,
  mta_software        TEXT,
  mta_version         TEXT,
  mta_classification  TEXT,
  raw_received        TEXT        NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mta_fingerprints_email_hop_key UNIQUE (email_id, hop_index)
);

-- ── INDEXES ──────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_header_analyses_email
  ON header_analyses(email_id);

CREATE INDEX IF NOT EXISTS idx_header_analyses_tenant
  ON header_analyses(tenant_id, analyzed_at DESC);

CREATE INDEX IF NOT EXISTS idx_header_analyses_spoof
  ON header_analyses(sender_spoofing_likely)
  WHERE sender_spoofing_likely = true;

CREATE INDEX IF NOT EXISTS idx_header_findings_analysis
  ON header_findings(analysis_id);

CREATE INDEX IF NOT EXISTS idx_header_findings_email
  ON header_findings(email_id);

CREATE INDEX IF NOT EXISTS idx_header_findings_severity
  ON header_findings(severity);

CREATE INDEX IF NOT EXISTS idx_header_findings_check_name
  ON header_findings(check_name);

CREATE INDEX IF NOT EXISTS idx_time_anomalies_email
  ON time_anomalies(email_id);

CREATE INDEX IF NOT EXISTS idx_dns_lookups_email
  ON dns_lookups(email_id);

CREATE INDEX IF NOT EXISTS idx_dns_lookups_query
  ON dns_lookups(query_name, query_type);

CREATE INDEX IF NOT EXISTS idx_mta_fingerprints_email
  ON mta_fingerprints(email_id, hop_index);
