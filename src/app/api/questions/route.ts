import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { checkRateLimit, checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { QuestionError, askQuestion } from '@/lib/product-questions'

export const dynamic = 'force-dynamic'

const schema = z.object({
  productId: z.string().min(1).max(40),
  question: z.string().trim().min(10, 'Please write a full question (10+ characters).').max(1000),
  email: z.string().trim().email().max(200).optional(),
  name: z.string().trim().max(60).optional(),
  // Honeypot: real visitors never see or fill it.
  website: z.string().max(0).optional(),
})

/**
 * POST — a shopper asks a question on a product page. Signed-in shoppers are
 * answered at their account email; guests give one. Nothing is public until
 * an admin answers and publishes it (lib/product-questions.ts).
 */
export async function POST(req: NextRequest) {
  const ipLimit = checkRateLimit(req, 'product-question', { limit: 5, windowMs: 60 * 60_000 })
  if (!ipLimit.allowed) return tooManyRequests(ipLimit.retryAfter)
  const session = await getServerSession(authOptions)
  if (session?.user?.id) {
    const userLimit = checkRateLimitKey(`product-question:user:${session.user.id}`, { limit: 10, windowMs: 24 * 60 * 60_000 })
    if (!userLimit.allowed) return tooManyRequests(userLimit.retryAfter)
  }
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' }, { status: 400 })
  }
  const email = session?.user?.email ?? parsed.data.email
  if (!email) return NextResponse.json({ error: 'Add your email so we can tell you when it’s answered.' }, { status: 400 })
  try {
    await askQuestion({
      productId: parsed.data.productId,
      question: parsed.data.question,
      email,
      name: parsed.data.name ?? session?.user?.name ?? null,
      userId: session?.user?.id ?? null,
    })
    return NextResponse.json({ ok: true }, { status: 201 })
  } catch (err) {
    if (err instanceof QuestionError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[questions] create failed:', err)
    return NextResponse.json({ error: 'Could not send your question — try again.' }, { status: 500 })
  }
}
