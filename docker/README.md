# Local Docker Stack

This folder supports the local DeepMail dependency stack:

- PostgreSQL 16 with `deepmail_auth`, `deepmail_tenant`, `deepmail_ingest`, and `deepmail_parser`
- NATS with JetStream enabled
- MinIO with `deepmail-quarantine` and `deepmail-attachments` buckets

Start it from the repository root:

```powershell
docker compose up -d
```

Useful local endpoints:

- PostgreSQL: `localhost:5432`
- NATS: `localhost:4222`
- NATS monitoring: `http://localhost:8222`
- MinIO S3 API: `http://localhost:9000`
- MinIO console: `http://localhost:9001`

The development credentials are intentionally simple and live only in
`docker-compose.yml` / `.env.example`. Replace them before using this outside
local development.
