import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { AGENDA_MAX, getMemberBooking, memberCancel, memberReschedule, memberUpdate } from '@/lib/vip/coaching/bookings'
import { coachingRateLimit, readJson } from '@/lib/vip/coaching/api'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/vip/coaching/bookings/:id — one of the member's own calls (404 for anyone else's). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { id } = await params
  const b = await getMemberBooking(gate.viewer.userId, id)
  if (!b) return vipJson({ error: 'Not found' }, { status: 404 })
  return vipJson({ booking: b })
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('cancel'), reason: z.string().max(600).nullish() }),
  z.object({ action: z.literal('reschedule'), startsAt: z.string().datetime(), coachId: z.string().min(1).max(64).optional() }),
  z.object({ action: z.literal('update'), agenda: z.string().max(AGENDA_MAX * 2).nullish(), shareFitness: z.boolean().optional() }),
])

/** POST /api/vip/coaching/bookings/:id — cancel / reschedule (until the cutoff) or edit the agenda. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const limited = coachingRateLimit(gate.viewer.userId)
  if (limited) return limited
  const { id } = await params
  const body = await readJson(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  const r =
    d.action === 'cancel'
      ? await memberCancel(gate.viewer, id, d.reason)
      : d.action === 'reschedule'
        ? await memberReschedule(gate.viewer, id, { startsAt: new Date(d.startsAt), coachId: d.coachId })
        : await memberUpdate(gate.viewer, id, { agenda: d.agenda, shareFitness: d.shareFitness })
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson(r)
}
