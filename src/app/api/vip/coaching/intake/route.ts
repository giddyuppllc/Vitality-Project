import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { listMemberIntakes, listMyPlan, programAccess, submitIntake } from '@/lib/vip/coaching/programs'
import { coachingRateLimit, readJson } from '@/lib/vip/coaching/api'

export const dynamic = 'force-dynamic'

/** GET /api/vip/coaching/intake — the member's intakes, assigned programs, and whether their level includes a custom program. */
export async function GET() {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const [{ eligible }, intakes, plan] = await Promise.all([programAccess(gate.viewer), listMemberIntakes(gate.viewer.userId), listMyPlan(gate.viewer.userId)])
  // The team's working notes never leave the admin.
  return vipJson({ eligible, intakes: intakes.map(({ teamNotes: _t, ...i }) => i), plan })
}

const schema = z.object({
  goals: z.string().max(4000),
  experience: z.string().max(160),
  equipment: z.string().max(2000),
  daysPerWeek: z.number().int().min(1).max(7),
  sessionMinutes: z.number().int().min(10).max(240).nullish(),
  limitations: z.string().max(4000).nullish(),
  notes: z.string().max(4000).nullish(),
})

/** POST /api/vip/coaching/intake — send (or update, until the team starts) a training intake. */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const limited = coachingRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readJson(req, schema)
  if ('error' in body) return body.error
  const r = await submitIntake(gate.viewer, body.data)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true, id: r.id, updated: r.updated }, { status: r.updated ? 200 : 201 })
}
