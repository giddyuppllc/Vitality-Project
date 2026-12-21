import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { cancelRestockSignup } from '@/lib/restock-signup'

export const dynamic = 'force-dynamic'

/**
 * POST { token } — remove a back-in-stock request (the link in its email opens
 * /stock-alerts/cancel/<token>, which posts here; a GET never changes
 * anything, so mail scanners that prefetch links can't cancel requests).
 */
export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, 'stock-alerts-cancel', { limit: 20, windowMs: 10 * 60_000 })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const body = await req.json().catch(() => null)
  const token = typeof body?.token === 'string' ? body.token : ''
  const row = await cancelRestockSignup(token)
  if (!row) return NextResponse.json({ error: 'This link is no longer valid.' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
