import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { qboConfig } from '@/lib/quickbooks/connection'
import { consentUrl } from '@/lib/quickbooks/core'
import { publicUrl } from '@/lib/public-url'

/**
 * GET — "Connect QuickBooks" on /admin/billing: off to Intuit's consent screen.
 * The random `state` is held in an httpOnly cookie for ten minutes and must come
 * back unchanged (OAuth CSRF).
 */
export const dynamic = 'force-dynamic'

const STATE_COOKIE = 'qbo_oauth_state'

export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const c = qboConfig()
  if (c.missing.length) {
    return NextResponse.redirect(publicUrl(req, '/admin/billing?quickbooks=not-configured'), 303)
  }
  const state = randomBytes(24).toString('base64url')
  const res = NextResponse.redirect(consentUrl({ clientId: c.clientId, redirectUri: c.redirectUri, state }), 303)
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/admin/quickbooks',
    maxAge: 600,
  })
  return res
}
