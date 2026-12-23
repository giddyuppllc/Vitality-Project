/**
 * QuickBooks — the pure half (no database, no network), so it can be tested
 * against fixed inputs. Ported from the ReVia Pro / reviawholesale builds.
 *
 *   · Where Intuit is (sandbox or production) and the OAuth consent URL.
 *   · Token rotation: Intuit hands back a NEW refresh token on (almost) every
 *     refresh and the old one dies soon after; `nextTokens` keeps the new one.
 *   · Request-Ids (Intuit's no-double-charge key), amounts, and the decline
 *     retry schedule for membership renewals.
 */

export const QBO_SCOPES = ['com.intuit.quickbooks.accounting', 'com.intuit.quickbooks.payment'] as const
export const AUTH_URL = 'https://appcenter.intuit.com/connect/oauth2'
export const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer'
export const REVOKE_URL = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke'
export const MINOR_VERSION = '75'
export const PROVIDER = 'quickbooks'

export type QboEnv = 'production' | 'sandbox'
export const qboEnv = (v: string | undefined): QboEnv =>
  String(v ?? '').trim().toLowerCase() === 'sandbox' ? 'sandbox' : 'production'
/** Accounting API (customers, items, sales receipts). */
export const accountingBase = (env: QboEnv) =>
  env === 'sandbox' ? 'https://sandbox-quickbooks.api.intuit.com' : 'https://quickbooks.api.intuit.com'
/** QuickBooks Payments API (card tokens, cards on file, charges, refunds). */
export const paymentsBase = (env: QboEnv) => (env === 'sandbox' ? 'https://sandbox.api.intuit.com' : 'https://api.intuit.com')

export function consentUrl(input: { clientId: string; redirectUri: string; state: string }): string {
  const q = new URLSearchParams({
    client_id: input.clientId,
    response_type: 'code',
    scope: QBO_SCOPES.join(' '),
    redirect_uri: input.redirectUri,
    state: input.state,
  })
  return `${AUTH_URL}?${q.toString()}`
}

export type TokenSet = { accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date | null }

export function nextTokens(
  prev: TokenSet | null,
  r: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; x_refresh_token_expires_in?: unknown },
  now: Date,
): TokenSet | null {
  const access = typeof r.access_token === 'string' ? r.access_token.trim() : ''
  if (!access) return null
  const sentRefresh = typeof r.refresh_token === 'string' ? r.refresh_token.trim() : ''
  const refresh = sentRefresh || prev?.refreshToken || ''
  if (!refresh) return null
  const secs = (v: unknown, fallback: number) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : fallback
  }
  return {
    accessToken: access,
    refreshToken: refresh,
    accessExpiresAt: new Date(now.getTime() + secs(r.expires_in, 3600) * 1000),
    refreshExpiresAt: sentRefresh
      ? new Date(now.getTime() + secs(r.x_refresh_token_expires_in, 100 * 24 * 3600) * 1000)
      : (prev?.refreshExpiresAt ?? null),
  }
}

export const needsRefresh = (accessExpiresAt: Date, now: Date, marginMs = 5 * 60_000) =>
  accessExpiresAt.getTime() - now.getTime() < marginMs
export const sealable = (t: TokenSet) => JSON.stringify({ a: t.accessToken, r: t.refreshToken })
export function fromSealed(json: string, row: { accessExpiresAt: Date; refreshExpiresAt: Date | null }): TokenSet | null {
  try {
    const v = JSON.parse(json) as { a?: unknown; r?: unknown }
    if (typeof v.a !== 'string' || typeof v.r !== 'string' || !v.a || !v.r) return null
    return { accessToken: v.a, refreshToken: v.r, accessExpiresAt: row.accessExpiresAt, refreshExpiresAt: row.refreshExpiresAt }
  } catch {
    return null
  }
}

/** Cents → the "25.00" string QuickBooks Payments wants. */
export const paymentsAmount = (cents: number) => (Math.round(cents) / 100).toFixed(2)

/** A Request-Id: Intuit treats a repeat as the same call. ≤ 50 chars, [A-Za-z0-9-]. */
export const requestId = (...parts: string[]) => parts.join('-').replace(/[^A-Za-z0-9-]/g, '').slice(0, 50)

/** A QuickBooks query string literal. */
export const qboLiteral = (s: string) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

/**
 * No answer, or Intuit's side failed (5xx, 408, 429): the charge may have been
 * CAPTURED with the answer lost. Such an attempt is replayed with the SAME
 * Request-Id — Intuit answers a repeat with the original charge — never as a
 * new attempt, which could charge the card twice.
 */
export const outcomeUnknown = (r: { ok: boolean; status?: number }) =>
  !r.ok && (r.status === undefined || r.status >= 500 || r.status === 408 || r.status === 429)

/* ── renewal declines ─────────────────────────────────────────────────── */

/**
 * Automatic card attempts on one renewal invoice: on the renewal date, then 2
 * and 5 days later. All three sit inside the 14-day grace in
 * lib/membershipLapse.ts, so a member whose card keeps failing still gets the
 * overdue reminders and, at the end of grace, the existing pause.
 */
export const RETRY_AFTER_DAYS = [2, 3] as const
export const MAX_AUTO_ATTEMPTS = RETRY_AFTER_DAYS.length + 1

/** Hard ceiling on attempts per invoice, member and admin retries included. */
export const MAX_ATTEMPTS_PER_INVOICE = 8

/** An attempt row stuck at "pending" this long is treated as an unknown outcome. */
export const STALE_PENDING_MS = 10 * 60_000

/** When the cron may try again after `failures` failed attempts (null: no more automatic tries). */
export function nextAttemptAt(failures: number, now: Date): Date | null {
  if (failures < 1 || failures >= MAX_AUTO_ATTEMPTS) return null
  const days = RETRY_AFTER_DAYS[failures - 1]
  return new Date(now.getTime() + days * 86_400_000)
}

/** "xxxxxxxxxxxx4242" → "4242". */
export const last4Of = (masked: unknown) => {
  const digits = String(masked ?? '').replace(/\D/g, '')
  return digits.length >= 4 ? digits.slice(-4) : null
}

/** Payments' card brand ("Visa", "MC", "AMEX"…) → how it reads on the page. */
export function brandLabel(raw: unknown): string {
  const v = String(raw ?? '').trim()
  const k = v.toUpperCase().replace(/[^A-Z]/g, '')
  const map: Record<string, string> = {
    VISA: 'Visa',
    MC: 'Mastercard',
    MASTERCARD: 'Mastercard',
    AMEX: 'American Express',
    AMERICANEXPRESS: 'American Express',
    DISC: 'Discover',
    DISCOVER: 'Discover',
    DINERS: 'Diners Club',
    JCB: 'JCB',
  }
  return map[k] ?? (v || 'Card')
}
