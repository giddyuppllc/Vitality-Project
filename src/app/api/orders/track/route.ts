import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { lookupOrder } from '@/lib/order-tracking'

export const dynamic = 'force-dynamic'

/** POST { orderNumber, email } — public order status lookup (/track). */
export async function POST(req: NextRequest) {
  // Tight per-IP cap: the pair is the only secret, so guessing must be slow.
  const rl = checkRateLimit(req, 'order-track', { limit: 10, windowMs: 10 * 60_000 })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const body = (await req.json().catch(() => null)) as { orderNumber?: unknown; email?: unknown } | null
  const order = await lookupOrder(body?.orderNumber, body?.email)
  if (!order) {
    return NextResponse.json(
      { error: "We couldn't find an order with that number and email. Check both match your order confirmation." },
      { status: 404 },
    )
  }
  return NextResponse.json({ order }, { headers: { 'Cache-Control': 'no-store' } })
}
