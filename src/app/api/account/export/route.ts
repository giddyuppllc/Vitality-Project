import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { buildAccountExport } from '@/lib/account-privacy'

export const dynamic = 'force-dynamic'

/** GET — "Download my data": the signed-in customer's own data as a JSON file. */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  const limited = checkRateLimitKey(`account-export:${session.user.id}`, { limit: 3, windowMs: 60 * 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)

  const data = await buildAccountExport(session.user.id)
  if (!data) return NextResponse.json({ error: 'Account not found' }, { status: 404 })
  await logAudit({ userId: session.user.id, userEmail: session.user.email, action: 'account.export', entityType: 'User', entityId: session.user.id })
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="vitality-my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    },
  })
}
