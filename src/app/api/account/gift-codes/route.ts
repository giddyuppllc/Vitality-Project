import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { checkRateLimit, checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { redeemGiftCode } from '@/lib/gift-codes'

export const dynamic = 'force-dynamic'

const schema = z.object({ code: z.string().min(1).max(40) })

/** POST {code} — redeem a gift code into this account's store credit. */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Sign in to redeem a gift code' }, { status: 401 })
  // Guessing codes: a handful of tries per account and per address.
  const byUser = checkRateLimitKey(`gift-redeem:${session.user.id}`, { limit: 10, windowMs: 15 * 60_000 })
  if (!byUser.allowed) return tooManyRequests(byUser.retryAfter)
  const byIp = checkRateLimit(req, 'gift-redeem', { limit: 20, windowMs: 15 * 60_000 })
  if (!byIp.allowed) return tooManyRequests(byIp.retryAfter)

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a gift code' }, { status: 400 })
  const r = await redeemGiftCode({ id: session.user.id, email: session.user.email }, parsed.data.code)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
  await logAudit({
    userId: session.user.id,
    userEmail: session.user.email,
    action: 'gift_code.redeem',
    entityType: 'GiftCode',
    metadata: { code: r.code, amountCents: r.amountCents },
  })
  return NextResponse.json({ ok: true, amountCents: r.amountCents, balanceCents: r.balanceCents })
}
