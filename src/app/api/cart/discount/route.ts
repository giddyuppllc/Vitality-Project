import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { previewDiscountCode } from '@/lib/checkout-discount'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'

// POST /api/cart/discount  { items: CartRef[], code }
//
// The cart and checkout "Apply" button: says whether a code applies to this
// cart and what it takes off, priced exactly as /api/checkout-zelle will
// charge it (lib/checkout-discount previewDiscountCode). Read-only — the code
// is validated again, and a use claimed, only when the order is placed.
// Rate limited per IP so the endpoint can't be used to guess codes.

export const dynamic = 'force-dynamic'

const schema = z.object({
  code: z.string().trim().min(1, 'Enter a code').max(64),
  items: z
    .array(
      z.object({
        productId: z.string(),
        variantId: z.string().nullable().optional(),
        quantity: z.number().int().min(1).max(99),
      }),
    )
    .min(1, 'Your cart is empty')
    .max(50),
})

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, 'cart-discount', { limit: 20, windowMs: 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)
  try {
    const { code, items } = schema.parse(await req.json())
    const session = await getServerSession(authOptions)
    const preview = await previewDiscountCode(code, {
      userId: session?.user?.id ?? null,
      email: session?.user?.email ?? null,
      items,
    })
    return NextResponse.json(preview)
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0].message }, { status: 400 })
    }
    if (err instanceof SyntaxError) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    }
    console.error('[api/cart/discount] error:', err)
    return NextResponse.json({ error: 'Could not check that code' }, { status: 500 })
  }
}
