import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { checkRateLimit, checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { verifyTurnstile } from '@/lib/turnstile'
import { pendingTargetsFor, signUpForRestock } from '@/lib/restock-signup'

export const dynamic = 'force-dynamic'

/**
 * "Email me when it's back" on a sold-out size.
 *
 *   GET  ?productId=   the sizes the signed-in shopper is already waiting on
 *   POST { productId, variantId?, email?, turnstileToken? }
 *        signed in: one click, their account email is used (any body email is ignored)
 *        guest:     email required, Turnstile-checked, rate-limited
 */
export async function GET(req: NextRequest) {
  const productId = req.nextUrl.searchParams.get('productId') ?? ''
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || !productId) return NextResponse.json({ targets: [] })
  return NextResponse.json({ targets: await pendingTargetsFor(session.user.id, session.user.email, productId) })
}

const schema = z.object({
  productId: z.string().min(1).max(64),
  variantId: z.string().min(1).max(64).nullable().optional(),
  email: z.string().trim().max(254).optional(),
  turnstileToken: z.string().max(4096).nullable().optional(),
})
const emailOk = z.string().email()

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, 'stock-alerts', { limit: 10, windowMs: 10 * 60_000 })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Please check the form.' }, { status: 400 })
  const d = parsed.data

  const session = await getServerSession(authOptions)
  let email: string
  let userId: string | null = null
  if (session?.user?.id && session.user.email) {
    email = session.user.email
    userId = session.user.id
  } else {
    email = (d.email ?? '').toLowerCase()
    if (!emailOk.safeParse(email).success) return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 })
    // One address can't be used to flood requests from many IPs either.
    const perEmail = checkRateLimitKey(`stock-alerts-email:${email}`, { limit: 5, windowMs: 60 * 60_000 })
    if (!perEmail.allowed) return tooManyRequests(perEmail.retryAfter)
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null
    if (!(await verifyTurnstile(d.turnstileToken, ip))) {
      return NextResponse.json({ error: 'Verification failed. Please try again.' }, { status: 400 })
    }
  }

  const r = await signUpForRestock({ productId: d.productId, variantId: d.variantId ?? null, email, userId })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, status: r.status })
}
