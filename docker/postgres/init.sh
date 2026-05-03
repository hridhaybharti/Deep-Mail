#!/bin/sh
set -eu

create_database() {
  db_name="$1"
  if psql --username "$POSTGRES_USER" --dbname postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$db_name'" | grep -q 1; then
    echo "Database already exists: $db_name"
  else
    echo "Creating database: $db_name"
    createdb --username "$POSTGRES_USER" "$db_name"
  fi
}

create_database deepmail_auth
create_database deepmail_tenant
create_database deepmail_ingest
create_database deepmail_parser

psql --username "$POSTGRES_USER" --dbname deepmail_auth --set ON_ERROR_STOP=1 --file /migrations/deepmail-auth/0001_init_auth.sql
psql --username "$POSTGRES_USER" --dbname deepmail_tenant --set ON_ERROR_STOP=1 --file /migrations/deepmail-tenant/0001_init_tenant.sql
psql --username "$POSTGRES_USER" --dbname deepmail_ingest --set ON_ERROR_STOP=1 --file /migrations/deepmail-ingest/0001_init_ingest.sql
psql --username "$POSTGRES_USER" --dbname deepmail_parser --set ON_ERROR_STOP=1 --file /migrations/deepmail-parser/0001_init_parser.sql
