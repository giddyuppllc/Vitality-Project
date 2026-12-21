import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { ReturnError, createReturnRequest } from '@/lib/returns'

export const dynamic = 'force-dynamic'

const schema = z.object({
  orderId: z.string().min(1).max(40),
  items: z.array(z.object({ orderItemId: z.string().min(1).max(40), quantity: z.number().int().min(1).max(1000) })).min(1).max(50),
  reason: z.enum(['DAMAGED', 'WRONG_ITEM', 'MISSING_ITEM', 'NOT_AS_DESCRIBED', 'NO_LONGER_NEEDED', 'OTHER']),
  note: z.string().max(2000).optional().nullable(),
})

/**
 * POST — the signed-in customer asks to return items from one of their paid
 * orders. Only while returns are switched on (Settings → Fulfillment) and
 * within the return window; lib/returns.ts holds every rule.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Sign in to request a return.' }, { status: 401 })
  const limited = checkRateLimitKey(`returns:${session.user.id}`, { limit: 10, windowMs: 60 * 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose the items, quantities and a reason.' }, { status: 400 })
  if (parsed.data.reason === 'OTHER' && !parsed.data.note?.trim()) {
    return NextResponse.json({ error: 'Tell us a little about the problem.' }, { status: 400 })
  }
  try {
    const rr = await createReturnRequest({ userId: session.user.id, ...parsed.data })
    return NextResponse.json({ id: rr.id, status: rr.status }, { status: 201 })
  } catch (err) {
    if (err instanceof ReturnError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[returns] create failed:', err)
    return NextResponse.json({ error: 'Could not send the request — try again.' }, { status: 500 })
  }
}
