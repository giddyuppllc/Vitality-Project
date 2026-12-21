#!/usr/bin/env bash
# Shared helpers for the database ops scripts (run on the production host, as
# root, from /opt/vitality). Secrets live only on the host, never in git:
#   /opt/vitality/.env.postgres   POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB
#   /opt/vitality/.backup.env     R2_ACCOUNT_ID / R2_BUCKET / R2_ACCESS_KEY_ID /
#                                 R2_SECRET_ACCESS_KEY (key scoped to ONE bucket)
#   /opt/vitality/.backup.pass    encryption passphrase (the owner keeps a copy
#                                 off the box — without it, off-box copies
#                                 cannot be read)
set -euo pipefail

APP_DIR=/opt/vitality
BACKUP_DIR="$APP_DIR/backups"
cd "$APP_DIR"

# shellcheck disable=SC1091
. "$APP_DIR/.backup.env"
PASS_FILE="$APP_DIR/.backup.pass"

dc() { docker compose "$@"; }

# psql inside the postgres container, as the app's database owner.
pg_sql() { dc exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -X -q -t -A -U "$POSTGRES_USER" -d "${1:-$POSTGRES_DB}"' sh "${1:-}"; }

encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$PASS_FILE" -in "$1" -out "$2"; }
decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$PASS_FILE" -in "$1" -out "$2"; }

# R2 (S3 API) via curl's SigV4 support; falls back to a pinned curl image when
# the host's curl is too old (< 7.75).
_r2_curl() {
  if curl --help all 2>/dev/null | grep -q -- '--aws-sigv4'; then
    curl -sS --fail --aws-sigv4 "aws:amz:auto:s3" --user "$R2_ACCESS_KEY_ID:$R2_SECRET_ACCESS_KEY" "$@"
  else
    docker run --rm -e R2_ACCESS_KEY_ID -e R2_SECRET_ACCESS_KEY -v "$BACKUP_DIR:$BACKUP_DIR" --entrypoint sh curlimages/curl:8.11.1 \
      -c 'curl -sS --fail --aws-sigv4 "aws:amz:auto:s3" --user "$R2_ACCESS_KEY_ID:$R2_SECRET_ACCESS_KEY" "$@"' sh "$@"
  fi
}
export R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY
r2_url() { echo "https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com/$R2_BUCKET/$1"; }
r2_put() { _r2_curl -T "$1" "$(r2_url "$2")" -o /dev/null; }
r2_get() { _r2_curl "$(r2_url "$1")" -o "$2"; }

# One row in cron_runs so the owner's System health page shows the job.
record_run() { # job status started_epoch_ms result
  local now_ms; now_ms=$(date +%s%3N)
  local dur=$(( now_ms - $3 ))
  local res=${4//\'/\'\'}
  printf "INSERT INTO cron_runs (id, job, \"startedAt\", \"finishedAt\", \"durationMs\", status, result, \"createdAt\") VALUES ('ops_' || md5(random()::text || clock_timestamp()::text), '%s', to_timestamp(%s / 1000.0), now(), %s, '%s', '%s', now());\n" \
    "$1" "$3" "$dur" "$2" "$res" | pg_sql >/dev/null 2>&1 || true
}
now_ms() { date +%s%3N; }
