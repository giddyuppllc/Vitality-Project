import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import {
  accountingBase,
  fromSealed,
  MINOR_VERSION,
  needsRefresh,
  nextTokens,
  paymentsBase,
  PROVIDER,
  qboEnv,
  REVOKE_URL,
  sealable,
  TOKEN_URL,
  type TokenSet,
} from './core'

/**
 * The store's QuickBooks Online connection (Kevin's company), used for
 * QuickBooks Payments membership charges and for booking each charge as a
 * SalesReceipt. Connected once from /admin/billing by whoever holds the
 * QuickBooks login.
 *
 * INERT until QBO_CLIENT_ID, QBO_CLIENT_SECRET, QBO_ENC_KEY and QBO_ENV are set
 * on the server AND an admin has connected: until then billingLive() is false,
 * the card option is not offered anywhere and Zelle works exactly as before.
 *
 * Tokens: one IntegrationToken row, access + refresh token sealed AES-256-GCM
 * under QBO_ENC_KEY. Refresh runs under a Postgres advisory lock and always
 * keeps the NEW refresh token Intuit returns.
 */

export function qboConfig() {
  const clientId = process.env.QBO_CLIENT_ID?.trim() ?? ''
  const clientSecret = process.env.QBO_CLIENT_SECRET?.trim() ?? ''
  const envRaw = process.env.QBO_ENV?.trim() ?? ''
  let key: Buffer | null = null
  try {
    const b = Buffer.from(process.env.QBO_ENC_KEY?.trim() ?? '', 'base64')
    key = b.length === 32 ? b : null
  } catch {
    key = null
  }
  const env = qboEnv(envRaw)
  const missing = [
    !clientId && 'QBO_CLIENT_ID',
    !clientSecret && 'QBO_CLIENT_SECRET',
    !key && 'QBO_ENC_KEY',
    !envRaw && 'QBO_ENV',
  ].filter(Boolean) as string[]
  const site = (process.env.NEXT_PUBLIC_APP_URL?.trim() || 'https://vitalityproject.global').replace(/\/+$/, '')
  return {
    clientId,
    clientSecret,
    key,
    env,
    redirectUri: process.env.QBO_REDIRECT_URI?.trim() || `${site}/api/admin/quickbooks/callback`,
    // Local testing only (scripts/fake-intuit.mjs). Never set in production.
    accountingBase: process.env.QBO_API_BASE?.trim().replace(/\/+$/, '') || accountingBase(env),
    paymentsBase: process.env.QBO_PAYMENTS_BASE?.trim().replace(/\/+$/, '') || paymentsBase(env),
    tokenUrl: process.env.QBO_TOKEN_URL?.trim() || TOKEN_URL,
    revokeUrl: process.env.QBO_REVOKE_URL?.trim() || REVOKE_URL,
    missing,
  }
}
export type QboConfig = ReturnType<typeof qboConfig>
export const qboConfigured = () => qboConfig().missing.length === 0

/** The card-token endpoint the BROWSER posts the card to (Intuit's; the number never reaches this server). */
export const cardTokenUrl = () => `${qboConfig().paymentsBase}/quickbooks/v4/payments/tokens`

/* ── sealing ───────────────────────────────────────────────────────────── */

function seal(plain: string, key: Buffer): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':')
}
function unseal(sealed: string, key: Buffer): string | null {
  try {
    const [v, iv, tag, ct] = sealed.split(':')
    if (v !== 'v1') return null
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'))
    d.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

/* ── tokens ────────────────────────────────────────────────────────────── */

const basic = (c: QboConfig) => `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64')}`

async function tokenCall(
  c: QboConfig,
  form: Record<string, string>,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; why: string }> {
  try {
    const res = await fetch(c.tokenUrl, {
      method: 'POST',
      headers: { authorization: basic(c), accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(20_000),
      cache: 'no-store',
    })
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      return { ok: false, why: `Intuit answered ${res.status}: ${String(body.error_description ?? body.error ?? 'no reason')}`.slice(0, 300) }
    }
    return { ok: true, body }
  } catch (err) {
    return { ok: false, why: `Could not reach Intuit: ${String((err as Error).message ?? err).slice(0, 160)}` }
  }
}

export const connection = () => prisma.integrationToken.findUnique({ where: { provider: PROVIDER } })

function openTokens(row: NonNullable<Awaited<ReturnType<typeof connection>>>, key: Buffer): TokenSet | null {
  const plain = unseal(row.sealed, key)
  return plain ? fromSealed(plain, row) : null
}

/** Cards can be charged right now: configured on the server and connected by an admin. */
export async function billingLive(): Promise<boolean> {
  if (!qboConfigured()) return false
  return Boolean(await connection().catch(() => null))
}

export async function exchangeCode(
  code: string,
  realmId: string,
  by: string,
): Promise<{ ok: true; companyName: string | null } | { ok: false; why: string }> {
  const c = qboConfig()
  if (c.missing.length || !c.key) return { ok: false, why: `Not set on the server: ${c.missing.join(', ')}` }
  const r = await tokenCall(c, { grant_type: 'authorization_code', code, redirect_uri: c.redirectUri })
  if (!r.ok) return r
  const t = nextTokens(null, r.body, new Date())
  if (!t) return { ok: false, why: "Intuit's answer had no tokens." }
  const sealed = seal(sealable(t), c.key)
  const existing = await connection()
  // A different company: the old company's item and customers mean nothing here.
  const sameCompany = existing?.realmId === realmId
  await prisma.integrationToken.upsert({
    where: { provider: PROVIDER },
    create: {
      provider: PROVIDER,
      realmId,
      sealed,
      accessExpiresAt: t.accessExpiresAt,
      refreshExpiresAt: t.refreshExpiresAt,
      connectedBy: by,
      refreshedAt: new Date(),
    },
    update: {
      realmId,
      sealed,
      accessExpiresAt: t.accessExpiresAt,
      refreshExpiresAt: t.refreshExpiresAt,
      connectedBy: by,
      connectedAt: new Date(),
      refreshedAt: new Date(),
      lastError: null,
      companyName: null,
      ...(sameCompany ? {} : { itemId: null }),
      version: { increment: 1 },
    },
  })
  let companyName: string | null = null
  try {
    const res = await fetch(
      `${c.accountingBase}/v3/company/${encodeURIComponent(realmId)}/companyinfo/${encodeURIComponent(realmId)}?minorversion=${MINOR_VERSION}`,
      { headers: { authorization: `Bearer ${t.accessToken}`, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) },
    )
    const body = (await res.json().catch(() => ({}))) as { CompanyInfo?: { CompanyName?: string } }
    companyName = res.ok ? (body.CompanyInfo?.CompanyName ?? null) : null
  } catch {
    companyName = null
  }
  if (companyName) await prisma.integrationToken.update({ where: { provider: PROVIDER }, data: { companyName } })
  return { ok: true, companyName }
}

/** The access token, refreshed under an advisory lock, keeping the rotated refresh token. */
export async function accessToken(force = false): Promise<{ ok: true; token: string; realmId: string } | { ok: false; why: string }> {
  const c = qboConfig()
  if (c.missing.length || !c.key) return { ok: false, why: 'QuickBooks is not connected.' }
  const key = c.key
  const row = await connection()
  if (!row) return { ok: false, why: 'QuickBooks is not connected.' }
  const current = openTokens(row, key)
  if (!current) return { ok: false, why: 'The stored QuickBooks connection cannot be read (QBO_ENC_KEY changed?) — connect again.' }
  if (!force && !needsRefresh(row.accessExpiresAt, new Date())) return { ok: true, token: current.accessToken, realmId: row.realmId }
  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(735190424)`
        const fresh = await tx.integrationToken.findUnique({ where: { provider: PROVIDER } })
        if (!fresh) return { ok: false as const, why: 'QuickBooks is not connected.' }
        const held = openTokens(fresh, key)
        if (!held) return { ok: false as const, why: 'The stored QuickBooks connection cannot be read — connect again.' }
        // Someone else refreshed while we waited for the lock.
        if (fresh.version !== row.version && !needsRefresh(fresh.accessExpiresAt, new Date())) {
          return { ok: true as const, token: held.accessToken, realmId: fresh.realmId }
        }
        const r = await tokenCall(c, { grant_type: 'refresh_token', refresh_token: held.refreshToken })
        if (!r.ok) {
          await tx.integrationToken.update({ where: { provider: PROVIDER }, data: { lastError: r.why } })
          return { ok: false as const, why: r.why }
        }
        const t = nextTokens(held, r.body, new Date())
        if (!t) return { ok: false as const, why: "Intuit's refresh answer had no tokens." }
        await tx.integrationToken.update({
          where: { provider: PROVIDER },
          data: {
            sealed: seal(sealable(t), key),
            accessExpiresAt: t.accessExpiresAt,
            refreshExpiresAt: t.refreshExpiresAt,
            refreshedAt: new Date(),
            lastError: null,
            version: { increment: 1 },
          },
        })
        return { ok: true as const, token: t.accessToken, realmId: fresh.realmId }
      },
      { timeout: 30_000, maxWait: 30_000 },
    )
  } catch (err) {
    return { ok: false, why: `Refresh failed: ${String((err as Error).message ?? err).slice(0, 200)}` }
  }
}

export async function disconnect(): Promise<{ revoked: boolean }> {
  const c = qboConfig()
  const row = await connection()
  let revoked = false
  if (row && c.key && c.clientId) {
    const t = openTokens(row, c.key)
    if (t) {
      try {
        const res = await fetch(c.revokeUrl, {
          method: 'POST',
          headers: { authorization: basic(c), accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ token: t.refreshToken }),
          signal: AbortSignal.timeout(15_000),
        })
        revoked = res.ok
      } catch {
        revoked = false
      }
    }
  }
  await prisma.integrationToken.deleteMany({ where: { provider: PROVIDER } })
  return { revoked }
}

export async function recordConnectionError(why: string | null) {
  await prisma.integrationToken.updateMany({ where: { provider: PROVIDER }, data: { lastError: why } }).catch(() => undefined)
}

export type ApiResult<T> = { ok: true; body: T; status: number } | { ok: false; why: string; status?: number }

/**
 * A QuickBooks Payments call. `requestId` is Intuit's Request-Id: a repeat with
 * the same id is the same call (the same charge, the same refund), never a second one.
 */
export async function paymentsCall<T>(
  method: 'POST' | 'DELETE' | 'GET',
  path: string,
  body: unknown,
  requestId: string,
  retried = false,
): Promise<ApiResult<T>> {
  const tok = await accessToken()
  if (!tok.ok) return tok
  try {
    const res = await fetch(`${qboConfig().paymentsBase}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${tok.token}`,
        accept: 'application/json',
        'content-type': 'application/json',
        'request-id': requestId,
      },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(30_000),
      cache: 'no-store',
    })
    if (res.status === 401 && !retried) {
      const again = await accessToken(true)
      if (!again.ok) return again
      return paymentsCall<T>(method, path, body, requestId, true)
    }
    const json = (await res.json().catch(() => ({}))) as T & { errors?: { message?: string; moreInfo?: string; code?: string }[] }
    if (!res.ok) {
      const e = (json as { errors?: { message?: string; moreInfo?: string; code?: string }[] }).errors?.[0]
      return {
        ok: false,
        status: res.status,
        why: `QuickBooks Payments ${res.status}: ${e?.message ?? 'error'}${e?.moreInfo ? ` — ${e.moreInfo}` : ''}`.slice(0, 300),
      }
    }
    return { ok: true, body: json, status: res.status }
  } catch (err) {
    return { ok: false, why: `Could not reach QuickBooks Payments: ${String((err as Error).message ?? err).slice(0, 160)}` }
  }
}

/** A QuickBooks Online accounting call (company-scoped path, e.g. "/customer"). */
export async function accountingCall<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  retried = false,
): Promise<ApiResult<T>> {
  const tok = await accessToken()
  if (!tok.ok) return tok
  const sep = path.includes('?') ? '&' : '?'
  const url = `${qboConfig().accountingBase}/v3/company/${encodeURIComponent(tok.realmId)}${path}${sep}minorversion=${MINOR_VERSION}`
  try {
    const res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${tok.token}`,
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25_000),
      cache: 'no-store',
    })
    if (res.status === 401 && !retried) {
      const again = await accessToken(true)
      if (!again.ok) return again
      return accountingCall<T>(method, path, body, true)
    }
    const json = (await res.json().catch(() => ({}))) as T & { Fault?: { Error?: { Message?: string; Detail?: string; code?: string }[] } }
    const fault = (json as { Fault?: { Error?: { Message?: string; Detail?: string }[] } }).Fault
    if (!res.ok || fault) {
      const e = fault?.Error?.[0]
      return { ok: false, status: res.status, why: `QuickBooks ${res.status}: ${e?.Message ?? 'error'}${e?.Detail ? ` — ${e.Detail}` : ''}`.slice(0, 400) }
    }
    return { ok: true, body: json, status: res.status }
  } catch (err) {
    return { ok: false, why: `Could not reach QuickBooks: ${String((err as Error).message ?? err).slice(0, 160)}` }
  }
}

export async function qboStatus() {
  const c = qboConfig()
  const row = c.missing.length ? null : await connection().catch(() => null)
  return {
    configured: c.missing.length === 0,
    missing: c.missing,
    env: c.env,
    redirectUri: c.redirectUri,
    connected: Boolean(row),
    companyName: row?.companyName ?? null,
    realmId: row?.realmId ?? null,
    connectedBy: row?.connectedBy ?? null,
    connectedAt: row?.connectedAt ?? null,
    refreshedAt: row?.refreshedAt ?? null,
    refreshExpiresAt: row?.refreshExpiresAt ?? null,
    lastError: row?.lastError ?? null,
  }
}
