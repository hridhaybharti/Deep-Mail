#!/usr/bin/env bash
#
# Upload a sample .eml to the local deepmail-ingest service.
#
# Usage:
#   examples/upload.sh                                    # uses clean-newsletter.eml
#   examples/upload.sh examples/sample-emails/phishing-spoof.eml
#   INGEST_URL=https://stage.deepmail.io examples/upload.sh ./other.eml
#
# Required env:
#   DEEPMAIL_JWT  — RS256-signed JWT with { sub: <user_uuid>, tenant_id: <uuid>, exp: ... }.
#                   See the deepmail-auth README for how to mint a dev token.
#
# Optional env:
#   INGEST_URL    — defaults to http://127.0.0.1:8080
#

set -euo pipefail

INGEST_URL="${INGEST_URL:-http://127.0.0.1:8080}"
ENDPOINT="${INGEST_URL%/}/api/v1/upload"
FILE="${1:-$(dirname "$0")/sample-emails/clean-newsletter.eml}"

if [[ -z "${DEEPMAIL_JWT:-}" ]]; then
    echo "error: DEEPMAIL_JWT env var is required" >&2
    echo "       (mint one with deepmail-auth or your IdP)" >&2
    exit 1
fi

if [[ ! -f "$FILE" ]]; then
    echo "error: file not found: $FILE" >&2
    exit 1
fi

echo "→ POST $ENDPOINT"
echo "  file: $FILE"
echo "  size: $(wc -c < "$FILE") bytes"
echo

curl -sS -X POST "$ENDPOINT" \
    -H "Authorization: Bearer ${DEEPMAIL_JWT}" \
    -F "file=@${FILE};type=message/rfc822" \
    -w "\n\nHTTP %{http_code}  (%{time_total}s)\n"
