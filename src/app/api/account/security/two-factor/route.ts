import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { reauthenticate } from '@/lib/account-auth'
import { beginSetup, confirmSetup, disableTwoFactor, regenerateRecoveryCodes, twoFactorStatus } from '@/lib/two-factor'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

/** GET — is two-step sign-in on, and how many recovery codes are left. */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  return NextResponse.json(await twoFactorStatus(session.user.id), { headers: noStore })
}

const schema = z.discriminatedUnion('action', [
  // Start setup: password first, so a borrowed session can't lock the owner out.
  z.object({ action: z.literal('begin'), password: z.string().min(1).max(200) }),
  z.object({ action: z.literal('confirm'), code: z.string().min(1).max(20) }),
  z.object({ action: z.literal('disable'), password: z.string().min(1).max(200), code: z.string().min(1).max(40) }),
  z.object({ action: z.literal('regenerate'), password: z.string().min(1).max(200), code: z.string().min(1).max(40) }),
])

/** POST {action: begin | confirm | disable | regenerate} */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  const userId = session.user.id
  const limited = checkRateLimitKey(`2fa-settings:${userId}`, { limit: 20, windowMs: 15 * 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Fill in every field.' }, { status: 400 })
  const a = parsed.data
  const status = await twoFactorStatus(userId)

  if (a.action === 'begin') {
    if (status.enabled) return NextResponse.json({ error: 'Two-step sign-in is already on.' }, { status: 409 })
    const auth = await reauthenticate(userId, a.password, undefined, { requireCode: false })
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    const setup = await beginSetup({ id: userId, email: auth.user.email })
    // The only time the secret leaves the server.
    return NextResponse.json(setup, { headers: noStore })
  }

  if (a.action === 'confirm') {
    if (status.enabled) return NextResponse.json({ error: 'Two-step sign-in is already on.' }, { status: 409 })
    const r = await confirmSetup(userId, a.code)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true, recoveryCodes: r.recoveryCodes }, { headers: noStore })
  }

  if (!status.enabled) return NextResponse.json({ error: 'Two-step sign-in is not on.' }, { status: 409 })
  const auth = await reauthenticate(userId, a.password, a.code, { context: a.action })
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (a.action === 'disable') {
    await disableTwoFactor(userId)
    return NextResponse.json({ ok: true })
  }
  const recoveryCodes = await regenerateRecoveryCodes(userId)
  return NextResponse.json({ ok: true, recoveryCodes }, { headers: noStore })
}
