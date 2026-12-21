import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { verifyLogin } from '@/lib/auth'
import { setSessionCookie } from '@/lib/vip/session'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { notifyNewDevice } from '@/lib/vip/notification-hooks'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const schema = z.object({
  identifier: z.string().min(1).max(200),
  password: z.string().min(1).max(200),
  // Two-step code or recovery code — sent on the second try when the account has it on.
  code: z.string().max(40).optional(),
})

/**
 * POST /api/vip/auth/login — direct sign-in on vitalityproject.vip with the
 * same email/username + password as .global (same User table, same check:
 * verifyLogin in lib/auth.ts, which also writes the audit rows). Accounts with
 * two-step sign-in answer 401 { twoFactorRequired: true } until a valid code
 * is sent with the same email + password.
 */
export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, 'vip-login', { limit: 10, windowMs: 15 * 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)

  // JSON only — a cross-site <form> cannot send this content type without a
  // CORS preflight, which closes the login-CSRF hole. Compare the MIME
  // essence: "text/plain; application/json" is still text/plain (safelisted,
  // no preflight) even though the string contains "application/json".
  const essence = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (essence !== 'application/json') {
    return NextResponse.json({ error: 'Unsupported content type' }, { status: 415 })
  }
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter your email (or username) and password.' }, { status: 400 })
  }
  const result = await verifyLogin({
    email: parsed.data.identifier,
    password: parsed.data.password,
    code: parsed.data.code,
  })
  if (!result.ok) {
    if (result.reason === 'TWO_FACTOR_REQUIRED') {
      return NextResponse.json({ error: 'Enter the 6-digit code from your authenticator app.', twoFactorRequired: true }, { status: 401 })
    }
    if (result.reason === 'TWO_FACTOR_INVALID') {
      return NextResponse.json({ error: 'That code did not match. Try the newest code, or a recovery code.', twoFactorRequired: true }, { status: 401 })
    }
    if (result.reason === 'TWO_FACTOR_LOCKED') {
      return NextResponse.json({ error: 'Too many wrong codes. Wait 15 minutes and try again.', twoFactorRequired: true }, { status: 429 })
    }
    return NextResponse.json({ error: 'That email/username and password did not match.' }, { status: 401 })
  }
  const user = result.user
  const res = NextResponse.json({ ok: true })
  res.headers.set('Cache-Control', 'no-store')
  await setSessionCookie(res, { id: user.id, email: user.email, name: user.name, role: user.role })
  // "New sign-in" notice when this browser/device is new for the member.
  void notifyNewDevice(user.id, req.headers.get('user-agent'))
  return res
}
