# DeepMail — examples

Quick-start fixtures for kicking the tyres on a local DeepMail stack.

## Layout

```
examples/
├── README.md                       this file
├── upload.sh                       curl wrapper for POST /api/v1/upload
└── sample-emails/
    ├── clean-newsletter.eml        SPF/DKIM/DMARC all pass, low risk
    └── phishing-spoof.eml          SPF fail, Reply-To mismatch, IP-literal Message-ID,
                                    PHPMailer 5.x, future-dated, weird timezone
```

## Prerequisites

- A running stack: `docker compose up` (Postgres, NATS, MinIO) at the repo root.
- The four services running:

  ```bash
  cargo run -p deepmail-ingest   # localhost:8080
  cargo run -p deepmail-parser   # NATS consumer; healthz on :9090
  cargo run -p deepmail-header   # NATS consumer; healthz on :9091
  ```

- A JWT signed with the same key whose public half ingest reads from
  `JWT_PUBLIC_KEY_PEM`. For local dev you can mint one with
  `deepmail-auth` or any RS256 tool — payload must include
  `{ "sub": "<user-uuid>", "tenant_id": "<tenant-uuid>", "exp": <unix> }`.

## Upload a clean message

```bash
export DEEPMAIL_JWT="$(cat dev.jwt)"
./examples/upload.sh
```

Expected: HTTP 202 with body `{ "email_id": "...", "status": "queued", "trace_id": "..." }`.

## Upload the phishing sample

```bash
./examples/upload.sh examples/sample-emails/phishing-spoof.eml
```

Within a few seconds you should see in the header service's stdout:

```
spoof=true  spf=fail  dkim=none  dmarc=fail  risk=≈0.55
```

…and the corresponding rows in `deepmail_header.header_findings`:

```sql
psql -d deepmail_header -c "
  SELECT check_name, severity, passed, evidence
  FROM header_findings
  WHERE email_id = '<email-id-from-curl-response>'
  ORDER BY severity;"
```

## Inspect pipeline progress

Each upload pre-creates 16 rows in `deepmail_ingest.job_progress`, one
per stage. Live status:

```sql
psql -d deepmail_ingest -c "
  SELECT stage, status, started_at, completed_at, duration_ms
  FROM job_progress
  WHERE email_id = '<email-id>'
  ORDER BY array_position(
    ARRAY['parse','header','dkim','geo','ip','intel','ioc','body',
          'sandbox_url','sandbox_file','sandbox_dynamic','hashdb',
          'scoring','ml','graph','report'], stage);"
```

(Today only `parse` and `header` are wired end-to-end; the rest stay
`pending` until their respective services come online.)

## Live pipeline dashboard

Open [`dashboard/index.html`](dashboard/index.html) in any browser
(no build step). Paste the `email_id` from the upload response and
the page polls `/api/v1/status/{email_id}` every 2 s, rendering the
16 pipeline stages and the 5 validation steps with live status pills.

To point at a non-local stack:

```
file:///path/to/dashboard/index.html?ingest=https://stage.deepmail.io&email=<uuid>
```

## Health probes

The consumer-only services don't expose a business HTTP endpoint, but
they both run a tiny side-server for orchestrators:

```bash
curl http://localhost:9090/healthz       # parser  (always 200)
curl http://localhost:9090/readyz        # parser  (200 if DB reachable)
curl http://localhost:9091/healthz       # header
curl http://localhost:9091/readyz        # header
curl http://localhost:8080/health        # ingest
```
