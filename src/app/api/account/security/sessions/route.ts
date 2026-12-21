import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { describeUserAgent, listAccountSessions, revokeAccountSession, revokeOtherSessions } from '@/lib/account-sessions'

export const dynamic = 'force-dynamic'

/** GET — this account's signed-in browsers/devices (current one marked). */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  const current = session.user.sid ?? null
  const rows = await listAccountSessions(session.user.id)
  return NextResponse.json(
    {
      sessions: rows.map((r) => ({
        id: r.id,
        device: describeUserAgent(r.userAgent),
        ip: r.ip,
        createdAt: r.createdAt,
        lastSeenAt: r.lastSeenAt,
        current: r.id === current,
      })),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('revoke'), id: z.string().min(1).max(100) }),
  z.object({ action: z.literal('others') }),
])

/** POST {action:'revoke', id} | {action:'others'} — sign a device out / every other device. */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const userId = session.user.id
  const current = session.user.sid ?? null

  if (parsed.data.action === 'revoke') {
    if (parsed.data.id === current) {
      return NextResponse.json({ error: 'Use Sign Out to end this session.' }, { status: 400 })
    }
    const ok = await revokeAccountSession(userId, parsed.data.id)
    if (!ok) return NextResponse.json({ error: 'That session is already signed out.' }, { status: 404 })
    await logAudit({ userId, userEmail: session.user.email, action: 'account.session.revoke', entityType: 'AccountSession', entityId: parsed.data.id })
    return NextResponse.json({ ok: true })
  }

  if (!current) return NextResponse.json({ error: 'Sign out and back in, then try again.' }, { status: 409 })
  const count = await revokeOtherSessions(userId, current, 'user_signed_out_others')
  return NextResponse.json({ ok: true, count })
}
