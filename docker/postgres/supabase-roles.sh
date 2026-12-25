#!/usr/bin/env bash
# Creates the api, payment, notification and ai roles on a Supabase project (runs init.sql next to this
# script) and saves their DATABASE_URLs to ~/.config/cinema/<env>.env (mode 600). Prints no secret.
#
# Usage, from the repo root: bash docker/postgres/supabase-roles.sh <env> <project-ref> <pooler-host>
# Example: bash docker/postgres/supabase-roles.sh staging abcdefghijklmnop aws-1-ap-southeast-1.pooler.supabase.com
# Running it again keeps the saved passwords. Needs Docker, python3 and openssl.
set -euo pipefail

env_name=${1:?env name, e.g. staging}
ref=${2:?project ref}
host=${3:?session pooler host}
out_dir="$HOME/.config/cinema"
out="$out_dir/$env_name.env"

# The admin password comes from .env.<env> at the repo root: SUPABASE_PW, else the password in the
# admin DATABASE_URL (URL-decoded).
PGPASSWORD=$(grep -E '^SUPABASE_PW=' ".env.$env_name" 2> /dev/null | cut -d= -f2- || true)
if [[ -z "$PGPASSWORD" ]]; then
  PGPASSWORD=$(grep -E '^DATABASE_URL=' ".env.$env_name" 2> /dev/null | cut -d= -f2- |
    python3 -c 'import sys, urllib.parse as u; print(u.urlsplit(sys.stdin.read().strip()).password or "", end="")' || true)
fi
if [[ -z "$PGPASSWORD" ]]; then
  read -rsp "Supabase database password (user postgres) for $env_name: " PGPASSWORD
  echo
fi
export PGPASSWORD

# Reuse passwords from an earlier run so the roles and the saved URLs stay in sync.
declare -A pass
if [[ -f "$out" ]]; then
  for role in api payment notification ai; do
    pass[$role]=$(grep "^${role^^}_DATABASE_URL=" "$out" | sed -E 's#.*://[^:]+:([^@]+)@.*#\1#' || true)
  done
fi
for role in api payment notification ai; do
  [[ -n "${pass[$role]:-}" ]] || pass[$role]=$(openssl rand -hex 24)
done

docker run --rm -i -e PGPASSWORD postgres:17.11-alpine \
  psql "host=$host port=5432 dbname=postgres user=postgres.$ref sslmode=require" \
  -v ON_ERROR_STOP=1 \
  -v api_password="${pass[api]}" \
  -v payment_password="${pass[payment]}" \
  -v notification_password="${pass[notification]}" \
  -v ai_password="${pass[ai]}" \
  -q < "$(dirname "$0")/init.sql"

mkdir -p "$out_dir"
umask 077
: > "$out"
for role in api payment notification ai; do
  echo "${role^^}_DATABASE_URL=postgres://$role.$ref:${pass[$role]}@$host:5432/postgres" >> "$out"
done

# Each role must log in through the pooler with its own password.
for role in api payment notification ai; do
  if docker run --rm -e PGPASSWORD="${pass[$role]}" postgres:17.11-alpine \
    psql "host=$host port=5432 dbname=postgres user=$role.$ref sslmode=require" -Atqc 'select current_user' > /dev/null; then
    echo "$role: login ok"
  else
    echo "$role: login FAILED" >&2
  fi
done

echo "Saved DATABASE_URLs to $out"
