#!/usr/bin/env bash
# Weekly restore drill (crontab: 30 4 * * 0). A backup only counts once it has
# been restored. Downloads the newest OFF-BOX hourly copy from R2 (proving the
# off-box copy and the passphrase both work), decrypts it, restores it into a
# scratch database next to the live one, and compares it with live:
#   - same set of tables
#   - total rows within 2% (the live database keeps moving after the dump)
#   - the core tables (users, orders, products, product_variants) not empty
# Records "Database restore test" in cron_runs, then drops the scratch DB.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

START=$(now_ms)
SCRATCH=vitality_restore_test
WORK="$BACKUP_DIR/restore-test"
mkdir -p "$WORK"
fail() { record_run "Database restore test" FAILED "$START" "$1"; echo "[restore-test] FAILED: $1" >&2; cleanup; exit 1; }
cleanup() { echo "DROP DATABASE IF EXISTS $SCRATCH;" | pg_sql postgres >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap 'fail "line $LINENO"' ERR

# Newest hourly key in R2 (list, newest name sorts last).
LIST=$(_r2_curl "https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com/$R2_BUCKET?list-type=2&prefix=hourly/&max-keys=1000")
KEY=$(echo "$LIST" | grep -o '<Key>[^<]*</Key>' | sed 's/<[^>]*>//g' | sort | tail -1)
[ -n "$KEY" ] || fail "no off-box backup found"
r2_get "$KEY" "$WORK/latest.enc"
decrypt "$WORK/latest.enc" "$WORK/latest.dump"

echo "DROP DATABASE IF EXISTS $SCRATCH; CREATE DATABASE $SCRATCH;" | pg_sql postgres
dc exec -T postgres sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $SCRATCH --no-owner --no-privileges --exit-on-error" < "$WORK/latest.dump"

COUNT_SQL="SELECT string_agg(t || '=' || n, ',' ORDER BY t) FROM (SELECT table_name AS t, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text::bigint AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE') x;"
LIVE=$(echo "$COUNT_SQL" | pg_sql)
REST=$(echo "$COUNT_SQL" | pg_sql "$SCRATCH")

VERDICT=$(python3 - "$LIVE" "$REST" <<'PY'
import sys
live = dict(kv.split('=') for kv in sys.argv[1].split(',') if kv)
rest = dict(kv.split('=') for kv in sys.argv[2].split(',') if kv)
problems = []
if set(live) != set(rest): problems.append(f"tables differ: {sorted(set(live) ^ set(rest))[:5]}")
lt = sum(int(v) for v in live.values()); rt = sum(int(v) for v in rest.values())
if lt and abs(lt - rt) / lt > 0.02: problems.append(f"rows {rt} vs live {lt}")
for t in ("users", "orders", "products", "product_variants"):
    if int(live.get(t, 0)) > 0 and int(rest.get(t, 0)) == 0: problems.append(f"{t} empty")
print("OK " + f"{len(rest)} tables, {rt} rows (live {lt})" if not problems else "BAD " + "; ".join(problems))
PY
)
trap - ERR
case "$VERDICT" in
  OK*) record_run "Database restore test" OK "$START" "${VERDICT#OK } from $KEY"; echo "[restore-test] ${VERDICT}"; cleanup ;;
  *)   fail "${VERDICT#BAD }" ;;
esac
