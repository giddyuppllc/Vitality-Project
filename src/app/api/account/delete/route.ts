import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { reauthenticate } from '@/lib/account-auth'
import { deleteAccount } from '@/lib/account-privacy'

export const dynamic = 'force-dynamic'

const schema = z.object({
  password: z.string().min(1).max(200),
  code: z.string().max(40).optional(),
  // Typed confirmation, so a stray request can't erase anything.
  confirm: z.literal('DELETE'),
})

/**
 * POST {password, code?, confirm:'DELETE'} — delete (anonymise) the signed-in
 * customer's account. Orders are kept for the store's records; see
 * lib/account-privacy.ts deleteAccount.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  const limited = checkRateLimitKey(`account-delete:${session.user.id}`, { limit: 5, windowMs: 15 * 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter your password and type DELETE to confirm.' }, { status: 400 })
  const auth = await reauthenticate(session.user.id, parsed.data.password, parsed.data.code, { context: 'account_delete' })
  if (!auth.ok) return NextResponse.json({ error: auth.error, twoFactorRequired: auth.twoFactorRequired ?? false }, { status: auth.status })

  const r = await deleteAccount(session.user.id)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, ordersKept: r.ordersKept })
}
