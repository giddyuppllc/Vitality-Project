# Backups, Disaster Recovery, and Restore

This document covers what's backed up automatically, what isn't, recovery
objectives, and the procedure to restore the Vitality Project from cold storage.

Last verified: 2026-12-21 (database moved to the Hetzner box).

---

## Inventory of data + where it lives

Since 2026-12-21 the database runs on the Hetzner box (postgres container,
`docker-compose.yml`), not Neon. Neon was kept unchanged for one week after the
move as a fallback (`NEON_DATABASE_URL` in `.env.production`).

| Data | System | Backup mechanism | Retention |
|---|---|---|---|
| Postgres database | **Hetzner box**, container `vitality_postgres`, volume `pgdata` | `scripts/ops/db-backup.sh` hourly: local dump + **encrypted** copy on Cloudflare R2 bucket `vitality-db-backups` (Edward's account) | Local: 48 hourly + 35 daily. R2: `hourly/` 14 days, `daily/` 365 days (bucket lifecycle rules) |
| `.env.production` (secrets) | Hetzner box | Encrypted daily copy in R2 `daily/env-production-<date>.enc` | 365 days |
| Uploaded files (CoAs, product images, member photos) | Hetzner box (`public/uploads`, `public/coa`, `private-uploads`) | Encrypted daily tarball in R2 `daily/files-<date>.tgz.enc` | 365 days |
| Application code | **GitHub** (`giddyuppllc/Vitality-Project`) | git | Indefinite |
| Container image | Rebuilt from source on each `master` push | n/a | n/a |
| GitHub Actions secrets | GitHub repo settings | Set manually | n/a |
| Resend / Cloudflare config | Provider dashboards | Provider | Provider |

**Encryption passphrase:** every off-box copy is AES-256 encrypted with the
passphrase in `/opt/vitality/.backup.pass`. The owner keeps a copy **off the
box** (password manager). Without it, the R2 copies cannot be read after a host
loss. The R2 key on the box (`/opt/vitality/.backup.env`) is scoped to the one
bucket — it cannot read any other bucket on the account.

**Proof the backups work:** `scripts/ops/db-restore-test.sh` runs weekly. It
downloads the newest **off-box** copy, decrypts it, restores it into a scratch
database and compares it with live. Both jobs write rows to `cron_runs`, so the
admin **System health** page shows "Database backup" and "Database restore
test" with their last success, and the overdue alert covers them.

Host crontab (root):

```
5 * * * *  /opt/vitality/scripts/ops/db-backup.sh       >> /var/log/vitality-backup.log 2>&1
30 4 * * 0 /opt/vitality/scripts/ops/db-restore-test.sh >> /var/log/vitality-backup.log 2>&1
```

---

## Recovery objectives

| Scenario | RTO (target) | RPO (target) |
|---|---|---|
| App crash, container won't start | **15 min** | 0 |
| Bad code deploy | **5 min** (`git revert` + push) | 0 |
| Bad DB migration / accidental delete | **30 min** (restore the last good hourly dump) | ≤ 1 hour |
| Hetzner host failure | **2–3 hr** (fresh box, restore env + files + database from R2, redeploy) | ≤ 1 hour |
| Cloudflare R2 loss | 0 (live DB unaffected); re-point backups | n/a |

### Restore the database from a backup

```bash
cd /opt/vitality
# newest local dump (or download + decrypt one from R2 — see db-restore-test.sh)
F=$(ls -1t backups/hourly/vitality-*.dump | head -1)
docker compose stop app
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE \"$POSTGRES_DB\" WITH (FORCE)" -c "CREATE DATABASE \"$POSTGRES_DB\""'
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error' < "$F"
docker compose up -d app
```

From R2 (host lost): download `hourly/…dump.enc` (or `daily/…`), then
`openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:.backup.pass -in X.enc -out X.dump`.

---

## Procedures

### 1. Rollback a bad deploy

```bash
# locally
git log --oneline -10            # find the last good commit
git revert <bad-sha>
git push origin master           # GH Actions auto-deploys
```

If you can't wait for CI:

```bash
ssh root@178.104.155.129
cd /opt/vitality
git fetch --all
git reset --hard <good-sha>
docker compose up -d --build app
```

### 2. Restore Postgres from a Neon snapshot (legacy — only while Neon is kept as the fallback, until 2026-12-28)

1. Open the Neon console → project → "Branches".
2. Click "Create branch from point-in-time" — pick the timestamp just before the damage.
3. Copy the new branch's connection string.
4. Either:
   - **Promote** the new branch (point the app at it) — fastest, but losses everything since the point chosen, or
   - **Selective copy**: use `pg_dump --table=...` from the branch then `psql` into the live DB.

Promote:

```bash
# On Hetzner — swap DATABASE_URL to the new branch's URL
ssh root@178.104.155.129
cd /opt/vitality
ts=$(date +%Y%m%d-%H%M%S)
cp .env.production .env.production.bak.before-pitr-${ts}
$EDITOR .env.production
# replace DATABASE_URL=... with the new branch URL (KEEP &pgbouncer=true&connection_limit=10)
docker compose up -d app
```

### 3. Restore an off-box env file

If `.env.production` is lost (host wipe) and you don't have a fresh copy:

1. Re-mint each secret from the source service:
   - `DATABASE_URL` from Neon console
   - `RESEND_API_KEY` from Resend dashboard
   - `NEXTAUTH_SECRET` — generate fresh with `openssl rand -base64 32` (this **logs out every active session**, fine in a DR)
   - `CRON_SECRET` — fresh `openssl rand -hex 32`
   - Stripe / Twilio / Turnstile — re-copy from their dashboards if configured
2. Rebuild env from `.env.example` template:
   ```bash
   cp /opt/vitality/.env.example /opt/vitality/.env.production
   $EDITOR /opt/vitality/.env.production
   ```
3. Restart:
   ```bash
   cd /opt/vitality && docker compose up -d app
   ```

### 4. Provision a fresh host from scratch

If the Hetzner box is unrecoverable:

```bash
# 1. New box (Hetzner CPX42 or larger), Ubuntu 24.04
# 2. Install Docker + docker-compose plugin
# 3. Add the deploy SSH key (DEPLOY_SSH_KEY in GitHub secrets)
# 4. Clone:
git clone https://github.com/zebrastrike/Vitality-Project.git /opt/vitality
cd /opt/vitality
# 5. Restore .env.production (per section 3)
# 6. First boot
docker compose up -d --build
# 7. Update HETZNER_HOST GitHub secret to the new IP so future deploys land
# 8. Update Cloudflare A record so vitalityproject.global points at the new IP
# 9. Re-install crontab from this repo's docs/crontab snapshot below
```

---

## Off-box env backup

Implemented: `scripts/ops/db-backup.sh` uploads an encrypted copy of
`.env.production` and the uploaded files to R2 once a day (see the top of this
document).

---

## Restored crontab snapshot

For DR, here's the expected `crontab -l` output on Hetzner (CRON_SECRET redacted):

```
*/30 * * * * curl -fsS -m 30 "http://localhost:3000/api/cron/abandoned-carts?secret=<CRON_SECRET>" >> /var/log/vitality-cron.log 2>&1
17 * * * * curl -fsS -m 60 "http://localhost:3000/api/cron/stale-zelle-orders?secret=<CRON_SECRET>" >> /var/log/vitality-cron.log 2>&1
41 * * * * curl -fsS -m 120 "http://localhost:3000/api/cron/store-notifications?secret=<CRON_SECRET>" >> /var/log/vitality-cron.log 2>&1
23 */6 * * * curl -fsS -m 60 "http://localhost:3000/api/cron/payment-reminders?secret=<CRON_SECRET>" >> /var/log/vitality-cron.log 2>&1
0 14 * * * curl -fsS -m 60 "http://localhost:3000/api/cron/membership-reminders?secret=<CRON_SECRET>" >> /var/log/vitality-cron.log 2>&1
30 13 * * * curl -fsS -m 120 "http://localhost:3000/api/cron/membership-monthly?secret=<CRON_SECRET>" >> /var/log/vitality-cron.log 2>&1
```

---

## Verification checklist after a restore

Run through this in order after any restore action:

- [ ] `curl https://vitalityproject.global/api/health` → `status: "ok"` with all components OK
- [ ] Sign in as admin at `/auth/login`
- [ ] Open `/admin/orders` — count of recent orders matches the DB you expected
- [ ] Open `/admin/cron-status` — most jobs say Healthy (or "no data" if `CronRun` table empty post-PITR — they'll repopulate at next tick)
- [ ] Place a test order at `/products/retatrutide` (5mg, $42) — confirm Zelle email lands
- [ ] Mark the test order paid — confirm the "ready to ship" admin email lands at `ADMIN_EMAIL`
- [ ] Click `/r/MICHEV759` (or any active affiliate code) and confirm the redirect sets `aff_code` cookie

---

## Cloudflare edge cache (since 2026-12-21)

Both zones (vitalityproject.global, vitalityproject.vip; Edward's Cloudflare
account, Free plan) have one Cache Rule in the `http_request_cache_settings`
phase:

- **When:** GET/HEAD, path not `/api/*`, path not `/admin*`, and no
  `next-auth.session-token` cookie.
- **Then:** eligible for cache; edge and browser TTL **respect origin**.

The origin decides what may be cached (`src/lib/edge-cache.ts`): anonymous
public pages send `Cloudflare-CDN-Cache-Control: public, max-age=60,
stale-while-revalidate=600, stale-if-error=86400` with `Cache-Tag: vp-html`;
account, cart, checkout, auth, wholesale, the clubhouse members' area and
unknown query strings send `no-store`. Admin saves purge tag `vp-html` on both
zones through `CLOUDFLARE_API_TOKEN` (a token with **Cache Purge only** on
these two zones), `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_ZONE_ID_VIP` in
`.env.production`.

To switch edge caching off: delete the rule in Cloudflare (Caching → Cache
Rules) on each zone; the site keeps working uncached.
