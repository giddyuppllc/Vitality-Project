import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { AGENDA_MAX, bookCall } from '@/lib/vip/coaching/bookings'
import { coachingRateLimit, readJson } from '@/lib/vip/coaching/api'

export const dynamic = 'force-dynamic'

const schema = z.object({
  coachId: z.string().min(1).max(64),
  startsAt: z.string().datetime(),
  agenda: z.string().max(AGENDA_MAX * 2).nullish(),
  shareFitness: z.boolean().optional(),
})

/** POST /api/vip/coaching/bookings — book a coaching call (allowance + availability checked, no double booking). */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const limited = coachingRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readJson(req, schema)
  if ('error' in body) return body.error
  const r = await bookCall(gate.viewer, { ...body.data, startsAt: new Date(body.data.startsAt) })
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true, id: r.id, status: r.status }, { status: 201 })
}
