import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { exchangeCode } from '@/lib/quickbooks/connection'
import { logAudit } from '@/lib/audit'
import { publicUrl } from '@/lib/public-url'

/**
 * GET — Intuit sends the admin back here with code, state and realmId. The
 * state must match the cookie /connect set; then the tokens are stored sealed
 * and the admin lands on /admin/billing.
 */
export const dynamic = 'force-dynamic'

const STATE_COOKIE = 'qbo_oauth_state'
const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

export async function GET(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const url = new URL(req.url)
  const done = (outcome: string, why?: string) => {
    const q = new URLSearchParams({ quickbooks: outcome })
    if (why) q.set('why', why.slice(0, 200))
    const res = NextResponse.redirect(publicUrl(req, `/admin/billing?${q.toString()}`), 303)
    res.cookies.set(STATE_COOKIE, '', { path: '/api/admin/quickbooks', maxAge: 0 })
    return res
  }
  const held = req.cookies.get(STATE_COOKIE)?.value ?? ''
  if (!same(held, url.searchParams.get('state') ?? '')) {
    return done('refused', 'The QuickBooks sign-in did not start here, or took too long. Press Connect again.')
  }
  if (url.searchParams.get('error')) return done('declined', 'QuickBooks access was not granted.')
  const code = url.searchParams.get('code') ?? ''
  const realmId = url.searchParams.get('realmId') ?? ''
  if (!code || !/^\d{1,30}$/.test(realmId)) return done('refused', "Intuit's answer was incomplete.")
  const r = await exchangeCode(code, realmId, admin.email ?? admin.id)
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: r.ok ? 'quickbooks.connect' : 'quickbooks.connect_failed',
    entityType: 'IntegrationToken',
    entityId: 'quickbooks',
    metadata: r.ok ? { realmId, companyName: r.companyName } : { realmId, why: r.why },
  })
  return r.ok ? done('connected') : done('failed', r.why)
}
