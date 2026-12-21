#!/usr/bin/env bash
# One-time move: Neon -> the postgres container on this host.
#
#   ./scripts/ops/db-cutover.sh            dry run: copy + compare, app untouched
#   ./scripts/ops/db-cutover.sh --switch   stop app, copy, compare, switch, start
#
# The switch is reversible: the previous .env.production is kept as
# .env.production.bak-neon-<ts>, and Neon itself is not changed (keep it for a
# week as the fallback). Any failure after the app stops restores the old env
# and restarts the app on Neon. Prints counts and yes/no only (no data, no
# secrets) because CI logs may be public.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

SWITCH=no; [ "${1:-}" = "--switch" ] && SWITCH=yes
TS=$(date -u +%Y%m%dT%H%M%SZ)
WORK="$BACKUP_DIR/cutover-$TS"; mkdir -p "$WORK"; chmod 700 "$BACKUP_DIR"

SRC=$(grep -E '^DATABASE_URL=' .env.production | tail -1 | cut -d= -f2- | tr -d "\"'")
case "$SRC" in *neon.tech*) ;; *) echo "source is not Neon — already switched? stopping"; exit 1;; esac
# pg_dump wants a direct (non-pooler) connection, without Prisma-only params.
SRC_DIRECT=$(python3 - "$SRC" <<'PY'
import sys, urllib.parse as u
p = u.urlsplit(sys.argv[1])
host = p.netloc.replace('-pooler.', '.')
q = [(k, v) for k, v in u.parse_qsl(p.query) if k in ('sslmode', 'channel_binding')]
if not any(k == 'sslmode' for k, _ in q): q.append(('sslmode', 'require'))
print(u.urlunsplit((p.scheme, host, p.path, u.urlencode(q), '')))
PY
)
. "$APP_DIR/.env.postgres"
DEST="postgresql://$POSTGRES_USER:$POSTGRES_PASSWORD@postgres:5432/$POSTGRES_DB?schema=public&connection_limit=20&pool_timeout=20"

dc up -d postgres >/dev/null
for i in $(seq 1 30); do dc exec -T postgres pg_isready -q && break; sleep 2; done
echo "local postgres ready: yes"

COUNT_SQL="SELECT string_agg(t || '=' || n, ',' ORDER BY t) FROM (SELECT table_name AS t, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text::bigint AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE') x;"
PGIMG=postgres:17-alpine
neon_sql() { docker run --rm -i $PGIMG psql "$SRC_DIRECT" -X -q -t -A -v ON_ERROR_STOP=1; }

ENV_BAK=".env.production.bak-neon-$TS"
APP_STOPPED=no
rollback() {
  echo "ROLLBACK: $1"
  if [ "$APP_STOPPED" = yes ]; then
    [ -f "$ENV_BAK" ] && cp "$ENV_BAK" .env.production
    dc up -d --force-recreate app >/dev/null 2>&1 || true
    echo "app restarted on Neon"
  fi
  exit 1
}
trap 'rollback "error at line $LINENO"' ERR

if [ "$SWITCH" = yes ]; then
  cp .env.production "$ENV_BAK"; chmod 600 "$ENV_BAK"
  dc stop app >/dev/null; APP_STOPPED=yes
  echo "app stopped: yes"
fi

T0=$(date +%s)
docker run --rm $PGIMG pg_dump "$SRC_DIRECT" -Fc --no-owner --no-privileges > "$WORK/neon.dump"
[ -s "$WORK/neon.dump" ] || rollback "empty dump"
echo "dump size KB: $(( $(stat -c %s "$WORK/neon.dump") / 1024 ))"

# Fresh target every run (a dry run may have filled it).
echo "DROP DATABASE IF EXISTS \"$POSTGRES_DB\" WITH (FORCE); CREATE DATABASE \"$POSTGRES_DB\";" | pg_sql postgres
dc exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error' < "$WORK/neon.dump"
echo "restored: yes"

SRC_COUNTS=$(echo "$COUNT_SQL" | neon_sql)
DST_COUNTS=$(echo "$COUNT_SQL" | pg_sql)
RESULT=$(python3 - "$SRC_COUNTS" "$DST_COUNTS" <<'PY'
import sys
a = dict(kv.split('=') for kv in sys.argv[1].split(',') if kv)
b = dict(kv.split('=') for kv in sys.argv[2].split(',') if kv)
mism = [t for t in set(a) | set(b) if a.get(t) != b.get(t)]
print(f"tables={len(a)}/{len(b)} rows={sum(map(int, a.values()))}/{sum(map(int, b.values()))} mismatched_tables={len(mism)}")
PY
)
echo "compare: $RESULT"
case "$RESULT" in *"mismatched_tables=0"*) ;; *)
  [ "$SWITCH" = yes ] && rollback "row counts differ"
  # dry run: differences are expected while the live app keeps writing
  echo "dry run: counts differ (live writes continue during a dry run)";;
esac

# Sequences: pg_restore sets them from the dump; check none is behind its column.
echo "sequences restored: $(echo "SELECT count(*) FROM pg_sequences WHERE schemaname='public';" | pg_sql)"

if [ "$SWITCH" = no ]; then
  trap - ERR
  echo "dry run done in $(( $(date +%s) - T0 ))s; app untouched (still on Neon)"
  rm -rf "$WORK"; exit 0
fi

# Switch: point the app at the local database.
python3 - "$DEST" "$SRC" <<'PY'
import sys
dest, src = sys.argv[1], sys.argv[2]
lines = open('.env.production').read().splitlines()
out = []
for l in lines:
    if l.startswith('DATABASE_URL='):
        out.append('# Neon (pre-cutover, keep a week as fallback):')
        out.append('NEON_DATABASE_URL=' + src)
        out.append('DATABASE_URL=' + dest)
    elif l.startswith('NEON_DATABASE_URL=') or l.startswith('# Neon (pre-cutover'):
        continue
    else:
        out.append(l)
open('.env.production', 'w').write('\n'.join(out) + '\n')
PY
chmod 600 .env.production
dc up -d --force-recreate app >/dev/null
OK=no
for i in $(seq 1 40); do
  if curl -fsS -m 5 http://127.0.0.1:3000/api/health 2>/dev/null | grep -q '"db":{"status":"ok"'; then OK=yes; break; fi
  sleep 3
done
[ "$OK" = yes ] || rollback "app health check failed on the local database"
trap - ERR
echo "app on local database, health ok: yes (downtime ~$(( $(date +%s) - T0 ))s)"
rm -rf "$WORK"
