import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { adminRetryCharge, CardBusyError } from '@/lib/membership-card'

export const dynamic = 'force-dynamic'

const schema = z.object({ membershipId: z.string().min(1).max(64) })

/** POST — charge a failed card renewal again (one new attempt on the open invoice). Audit-logged. */
export async function POST(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = schema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'membershipId is required' }, { status: 400 })
  try {
    const r = await adminRetryCharge(parsed.data.membershipId, { userId: admin.id, userEmail: admin.email })
    if (!r.ok) return NextResponse.json({ error: r.why, reason: r.reason }, { status: r.status })
    return NextResponse.json({ ok: true, chargeId: r.chargeId, orderId: r.orderId })
  } catch (err) {
    if (err instanceof CardBusyError) return NextResponse.json({ error: err.message }, { status: 409 })
    console.error('[admin/membership-billing/retry]', err)
    return NextResponse.json({ error: 'Retry failed' }, { status: 500 })
  }
}
