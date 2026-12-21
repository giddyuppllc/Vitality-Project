#!/usr/bin/env bash
# Hourly database backup (crontab: 5 * * * *).
#   1. pg_dump (custom format) from the postgres container, checked readable
#   2. encrypted copy uploaded to Cloudflare R2: hourly/<ts>.dump.enc
#      the first backup of each UTC day also goes to daily/<date>.dump.enc,
#      together with an encrypted copy of .env.production and the uploads
#   3. local retention: 48 hourly + 35 daily
#   4. a row in cron_runs ("Database backup") for the System health page
# R2 retention is a bucket lifecycle rule (hourly/ 14 days, daily/ 365 days).
set -euo pipefail
. "$(dirname "$0")/lib.sh"

START=$(now_ms)
TS=$(date -u +%Y%m%dT%H%M%SZ)
DAY=$(date -u +%Y-%m-%d)
mkdir -p "$BACKUP_DIR/hourly" "$BACKUP_DIR/daily"
chmod 700 "$BACKUP_DIR"
DUMP="$BACKUP_DIR/hourly/vitality-$TS.dump"

fail() { record_run "Database backup" FAILED "$START" "$1"; echo "[backup] FAILED: $1" >&2; exit 1; }
trap 'fail "line $LINENO"' ERR

dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -Z 6' > "$DUMP"
[ -s "$DUMP" ] || fail "empty dump"
# Readable as a custom-format archive (catches a truncated file).
dc exec -T postgres pg_restore --list < "$DUMP" > /dev/null || fail "dump not readable"
SIZE=$(stat -c %s "$DUMP")

encrypt "$DUMP" "$DUMP.enc"
r2_put "$DUMP.enc" "hourly/vitality-$TS.dump.enc"
rm -f "$DUMP.enc"

if [ ! -e "$BACKUP_DIR/daily/vitality-$DAY.dump" ]; then
  cp "$DUMP" "$BACKUP_DIR/daily/vitality-$DAY.dump"
  encrypt "$DUMP" "$BACKUP_DIR/daily/.tmp.enc"
  r2_put "$BACKUP_DIR/daily/.tmp.enc" "daily/vitality-$DAY.dump.enc"
  # The server settings file and uploaded files (CoAs, product images,
  # member photos) — the rest of what a fresh server would need.
  encrypt "$APP_DIR/.env.production" "$BACKUP_DIR/daily/.tmp.enc"
  r2_put "$BACKUP_DIR/daily/.tmp.enc" "daily/env-production-$DAY.enc"
  tar -C "$APP_DIR" -czf "$BACKUP_DIR/daily/.files.tgz" public/uploads public/coa private-uploads 2>/dev/null || true
  if [ -s "$BACKUP_DIR/daily/.files.tgz" ]; then
    encrypt "$BACKUP_DIR/daily/.files.tgz" "$BACKUP_DIR/daily/.tmp.enc"
    r2_put "$BACKUP_DIR/daily/.tmp.enc" "daily/files-$DAY.tgz.enc"
  fi
  rm -f "$BACKUP_DIR/daily/.tmp.enc" "$BACKUP_DIR/daily/.files.tgz"
fi

ls -1t "$BACKUP_DIR"/hourly/vitality-*.dump 2>/dev/null | tail -n +49 | xargs -r rm -f
ls -1t "$BACKUP_DIR"/daily/vitality-*.dump 2>/dev/null | tail -n +36 | xargs -r rm -f

trap - ERR
record_run "Database backup" OK "$START" "vitality-$TS.dump $((SIZE / 1024)) KB, uploaded"
echo "[backup] ok vitality-$TS.dump ($((SIZE / 1024)) KB)"
