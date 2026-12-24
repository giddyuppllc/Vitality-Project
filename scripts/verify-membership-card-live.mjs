// Live end-to-end for membership card billing (docs/quickbooks.md): the real
// build under `next start`, a throwaway Postgres (PGlite) and the fake Intuit
// (scripts/fake-intuit.mjs). Everything local; fake users only
// (zz-*@example.invalid); never reaches Intuit, a real database or a mail provider.
//
//   npm run build && npm run verify:membership-card
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, randomUUID } from 'node:crypto'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { startThrowawayDb, pushSchema } = await import(`${ROOT}/scripts/vip/throwaway-db.mjs`)
const { startFakeIntuit } = await import(`${ROOT}/scripts/fake-intuit.mjs`)
const { createRequire } = await import('node:module')
const require = createRequire(`${ROOT}/package.json`)
const bcrypt = require('bcryptjs')

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const db = await startThrowawayDb({ port: 54391 })
await pushSchema(db.url, `${ROOT}/prisma/schema.prisma`)
const fake = await startFakeIntuit(0)
const PORT = 3191
const BASE = `http://localhost:${PORT}`
const CRON = randomBytes(12).toString('hex')
const pw = 'ZZ-test-pass-1!'
const hash = bcrypt.hashSync(pw, 10)
const adminEmail = `zz-live-admin-${Date.now()}@example.invalid`
const memberEmail = `zz-live-member-${Date.now()}@example.invalid`
for (const [email, role] of [[adminEmail, 'ADMIN'], [memberEmail, 'CUSTOMER']]) {
  await db.query(
    `INSERT INTO users (id, email, name, "passwordHash", role, "emailVerified", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,now(),now(),now())`,
    [randomUUID(), email, role === 'ADMIN' ? 'ZZ Admin' : 'ZZ Member', hash, role],
  )
}

const env = {
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: db.url,
  NEXTAUTH_SECRET: 'zz-live-secret-not-real',
  NEXTAUTH_URL: BASE,
  NEXT_PUBLIC_APP_URL: BASE,
  CRON_SECRET: CRON,
  QBO_CLIENT_ID: 'fake-client-id',
  QBO_CLIENT_SECRET: 'fake-client-secret',
  QBO_ENC_KEY: randomBytes(32).toString('base64'),
  QBO_ENV: 'sandbox',
  QBO_TOKEN_URL: `${fake.url}/oauth2/v1/tokens/bearer`,
  QBO_REVOKE_URL: `${fake.url}/v2/oauth2/tokens/revoke`,
  QBO_API_BASE: fake.url,
  QBO_PAYMENTS_BASE: fake.url,
  // Blank, not absent: Next never lets a .env file override a variable that is
  // already set, so no real email/SMS key can be picked up from one.
  RESEND_API_KEY: '',
  TWILIO_ACCOUNT_SID: '',
  TWILIO_AUTH_TOKEN: '',
}
const server = spawn('npx', ['next', 'start', '-p', String(PORT)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d))
server.stderr.on('data', (d) => (serverLog += d))
for (let i = 0; i < 60; i++) {
  try {
    await fetch(`${BASE}/api/health`).catch(() => fetch(BASE))
    break
  } catch {
    await new Promise((r) => setTimeout(r, 1000))
  }
}

class Jar {
  c = new Map()
  take(res) {
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [kv] = sc.split(';')
      const i = kv.indexOf('=')
      const v = kv.slice(i + 1)
      if (v === '' || /max-age=0/i.test(sc)) this.c.delete(kv.slice(0, i))
      else this.c.set(kv.slice(0, i), v)
    }
  }
  header() {
    return [...this.c].map(([k, v]) => `${k}=${v}`).join('; ')
  }
}
async function http(jar, path, init = {}) {
  const res = await fetch(path.startsWith('http') ? path : `${BASE}${path}`, {
    ...init,
    redirect: 'manual',
    headers: { ...(init.headers ?? {}), cookie: jar.header() },
  })
  jar.take(res)
  return res
}
async function login(email) {
  const jar = new Jar()
  const csrf = await (await http(jar, '/api/auth/csrf')).json()
  const r = await http(jar, '/api/auth/callback/credentials', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrfToken: csrf.csrfToken, email, password: pw, json: 'true' }).toString(),
  })
  const s = await (await http(jar, '/api/auth/session')).json()
  if (!s?.user?.email) throw new Error(`login failed for ${email}: ${r.status}`)
  return jar
}

try {
  const anon = new Jar()
  // Inert-until-connected on the live server.
  let html = await (await http(anon, '/membership')).text()
  check('membership page: no card option before connect', !html.includes('data-testid="pay-method"') && html.includes('Pay via Zelle'))
  const cronOff = await (await http(anon, `/api/cron/membership-card-renewals?secret=${CRON}`)).json()
  check('card cron inert before connect', cronOff.inert === true)

  const admin = await login(adminEmail)
  const member = await login(memberEmail)

  html = await (await http(admin, '/admin/billing')).text()
  check('admin billing page renders, not connected', html.includes('Connect QuickBooks') && html.includes('Not connected'))

  // OAuth connect through the real routes.
  const go = await http(admin, '/api/admin/quickbooks/connect')
  const consent = new URL(go.headers.get('location'))
  check('connect redirects to Intuit consent', go.status === 303 && consent.host === 'appcenter.intuit.com' && consent.searchParams.get('redirect_uri') === `${BASE}/api/admin/quickbooks/callback`)
  const state = consent.searchParams.get('state')
  const cb = await http(admin, `/api/admin/quickbooks/callback?code=good-code&state=${state}&realmId=9130000000777`)
  check('callback stores connection', cb.status === 303 && cb.headers.get('location').includes('quickbooks=connected'), cb.headers.get('location'))
  const row = await db.query(`SELECT sealed, "companyName" FROM integration_tokens`)
  check('tokens sealed at rest', row.rows[0].sealed.startsWith('v1:') && !row.rows[0].sealed.includes('acc-'))

  html = await (await http(anon, '/membership')).text()
  check('membership page: card option once connected', html.includes('data-testid="pay-method"'))

  // Browser → Intuit tokenization, with CORS as a browser would see it.
  const tokRes = await fetch(`${fake.url}/quickbooks/v4/payments/tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ card: { number: '4111111111111111', expMonth: '09', expYear: '2031', cvc: '123', address: { postalCode: '85001' } } }),
  })
  const tok = await tokRes.json()
  check('card tokenized at Intuit (CORS open)', !!tok.value && tokRes.headers.get('access-control-allow-origin') === '*')

  const sub = await http(member, '/api/membership/subscribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tier: 'PLUS', paymentMethod: 'card', cardToken: tok.value }),
  })
  const subBody = await sub.json()
  check('card signup charged + active', sub.status === 200 && subBody.paid === true, JSON.stringify(subBody))
  const mem = (await db.query(`SELECT m.* FROM memberships m JOIN users u ON u.id = m."userId" WHERE u.email = $1`, [memberEmail])).rows[0]
  check('membership ACTIVE on card', mem.status === 'ACTIVE' && mem.paymentProvider === 'quickbooks' && mem.cardLast4 === '1111')

  html = await (await http(member, '/account/membership')).text()
  check('account page shows the card + switch', html.includes('Visa ending 1111') && html.includes('Switch to Zelle'))

  html = await (await http(admin, '/admin/members')).text()
  check('admin members list shows payment method', html.includes('Visa ending 1111'))

  // Renewal through the live cron route.
  await db.query(`UPDATE memberships SET "renewsAt" = ($2::timestamptz AT TIME ZONE 'UTC') WHERE id = $1`, [mem.id, new Date(Date.now() - 60_000).toISOString()])
  const cronRes = await (await http(anon, `/api/cron/membership-card-renewals?secret=${CRON}`)).json()
  check('renewal cron charged once', cronRes.charged === 1, JSON.stringify({ charged: cronRes.charged, examined: cronRes.examined }))
  const cronAgain = await (await http(anon, `/api/cron/membership-card-renewals?secret=${CRON}`)).json()
  check('second cron run charges nothing', cronAgain.charged === 0)
  const forbidden = await http(anon, '/api/cron/membership-card-renewals')
  check('cron refuses without secret', forbidden.status === 403)

  html = await (await http(admin, '/admin/billing')).text()
  check('admin billing shows connection + charges', html.includes('Fake Vitality Co') && html.includes('Sales receipt'))

  // Refund the latest card charge from admin.
  const paid = (await db.query(`SELECT id, total FROM orders WHERE email = $1 AND "paymentStatus" = 'PAID' ORDER BY "createdAt" DESC LIMIT 1`, [memberEmail])).rows[0]
  const ref = await http(admin, `/api/admin/orders/${paid.id}/refund`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amount: paid.total, reason: 'ZZ live refund', refundMethod: 'original' }),
  })
  const refBody = await ref.json()
  check('admin refund through QuickBooks Payments', ref.status === 200 && /^qbo_refund_/.test(refBody.refundRef) && fake.state().refunds.length === 1, refBody.error ?? '')

  // Member-only routes refuse anonymous callers.
  const pm = await http(anon, '/api/membership/payment-method', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"method":"zelle"}' })
  check('payment-method refuses anonymous', pm.status === 401)
  const retry = await http(member, '/api/admin/membership-billing/retry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ membershipId: mem.id }) })
  check('admin retry refuses a member', retry.status === 403)

  // Disconnect: card option disappears again.
  const dis = await http(admin, '/api/admin/quickbooks/disconnect', { method: 'POST' })
  html = await (await http(anon, '/membership')).text()
  check('disconnect removes the card option', dis.status === 200 && !html.includes('data-testid="pay-method"'))

  const leaks = (await db.query(`SELECT count(*)::int n FROM (SELECT row_to_json(t)::text x FROM memberships t UNION ALL SELECT row_to_json(t)::text FROM membership_charges t UNION ALL SELECT row_to_json(t)::text FROM orders t UNION ALL SELECT row_to_json(t)::text FROM audit_logs t) q WHERE x LIKE '%4111111111111111%'`)).rows[0].n
  check('card number nowhere in the database', leaks === 0)
  check('card number nowhere in the server log', !serverLog.includes('4111111111111111'))
} catch (err) {
  check('run', false, String(err?.stack ?? err))
} finally {
  server.kill('SIGTERM')
  await fake.stop()
  await db.stop()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed`)
  if (failed.length) console.log(serverLog.split('\n').filter((l) => /error|Error/.test(l)).slice(-20).join('\n'))
  process.exit(failed.length ? 1 : 0)
}
