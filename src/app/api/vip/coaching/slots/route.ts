import { NextRequest } from 'next/server'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { getMemberBooking, openSlots } from '@/lib/vip/coaching/bookings'

export const dynamic = 'force-dynamic'

/**
 * GET /api/vip/coaching/slots?coachId=…[&reschedule=<bookingId>] — open slots
 * for a coach (ISO instants; the page shows them in the member's own time).
 * With `reschedule`, the member's own call being moved does not block its time.
 */
export async function GET(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const coachId = req.nextUrl.searchParams.get('coachId') ?? ''
  if (!coachId || coachId.length > 64) return vipJson({ error: 'Pick a coach.' }, { status: 400 })
  const reschedule = req.nextUrl.searchParams.get('reschedule')
  let exclude: string | undefined
  if (reschedule) {
    const own = await getMemberBooking(gate.viewer.userId, reschedule)
    if (!own) return vipJson({ error: 'Not found' }, { status: 404 })
    exclude = own.id
  }
  const slots = await openSlots(coachId, { excludeBookingId: exclude })
  return vipJson({ slots: slots.map((s) => ({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() })) })
}
