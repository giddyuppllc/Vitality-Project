import { NextRequest } from 'next/server'
import { vipJson } from '@/lib/vip/access'
import { requireNutritionApi } from '@/lib/vip/nutrition/access'
import { nutritionError, nutritionRateLimit, readBody } from '@/lib/vip/nutrition/api'
import { latestIntake, submitIntake } from '@/lib/vip/nutrition/intake'
import { intakeSchema } from '@/lib/vip/nutrition/schemas'

export const dynamic = 'force-dynamic'

/** GET /api/vip/nutrition/intake — the member's latest intake (without the coach's private notes). */
export async function GET() {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const i = await latestIntake(gate.viewer.userId)
  if (!i) return vipJson({ intake: null })
  const { adminNotes: _private, ...rest } = i
  void _private
  return vipJson({ intake: rest })
}

/** POST — send (or, while still NEW, update) the intake form. */
export async function POST(req: NextRequest) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const limited = nutritionRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readBody(req, intakeSchema)
  if ('error' in body) return body.error
  try {
    const r = await submitIntake(gate.viewer.userId, gate.viewer.displayName, body.data)
    return vipJson({ ok: true, created: r.created, id: r.intake.id, status: r.intake.status })
  } catch (err) {
    return nutritionError(err, 'nutrition/intake')
  }
}
