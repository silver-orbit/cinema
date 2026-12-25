#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf '::error::%s\n' "$1" >&2
  exit 1
}

if [[ -z "${DATABASE_URL:-}" ]]; then
  fail "${BACKUP_TARGET^^}_DATABASE_URL is not set in the backup environment."
fi
for setting in R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_ACCOUNT_ID R2_BUCKET; do
  if [[ -z "${!setting:-}" ]]; then
    fail "$setting is not set in the backup environment."
  fi
done

endpoint="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"
printf '::add-mask::%s\n' "$R2_ACCOUNT_ID" "$endpoint"

timestamp=$(date -u +%Y-%m-%dT%H%M%SZ)
key="$BACKUP_TARGET/${timestamp%%T*}/$BACKUP_TARGET-$timestamp.dump"
dump=$(mktemp "$RUNNER_TEMP/db-backup.XXXXXX")
trap 'rm -f "$dump"' EXIT

# Suppress tool diagnostics because they may include parts of the connection URLs.
if ! docker run --rm --log-driver none --env DATABASE_URL postgres:17 sh -c '
  exec pg_dump --dbname="$DATABASE_URL" --no-password -Fc --strict-names \
    --schema=api --schema=payment --schema=notification --schema=ai --no-owner --no-privileges
' > "$dump" 2>/dev/null; then
  fail "Database dump failed for $BACKUP_TARGET. Check the Session pooler URL, admin access, and schema names."
fi

size=$(stat -c %s "$dump")
if ! AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
  aws s3 cp "$dump" "s3://$R2_BUCKET/$key" --endpoint-url "$endpoint" --region auto --quiet \
  > /dev/null 2>&1; then
  fail "R2 upload failed for $BACKUP_TARGET. Check the R2 credentials, account, and bucket settings."
fi

printf '%s (%s bytes)\n' "$key" "$size"
printf -- '- `%s` (%s bytes)\n' "$key" "$size" >> "$GITHUB_STEP_SUMMARY"
