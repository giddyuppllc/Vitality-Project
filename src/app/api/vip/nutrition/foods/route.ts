import { NextRequest } from 'next/server'
import { vipJson } from '@/lib/vip/access'
import { requireNutritionApi } from '@/lib/vip/nutrition/access'
import { nutritionError, nutritionRateLimit, readBody } from '@/lib/vip/nutrition/api'
import { foodView, saveOwnFood, searchForMember } from '@/lib/vip/nutrition/foods'
import { foodSchema } from '@/lib/vip/nutrition/schemas'

export const dynamic = 'force-dynamic'

/** GET /api/vip/nutrition/foods?q= — search the team's library, the member's own foods and meal templates. */
export async function GET(req: NextRequest) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const q = (req.nextUrl.searchParams.get('q') ?? '').slice(0, 80)
  return vipJson(await searchForMember(gate.viewer.userId, q))
}

/** POST — add one of the member's own private foods. */
export async function POST(req: NextRequest) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const limited = nutritionRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readBody(req, foodSchema.omit({ id: true, published: true }))
  if ('error' in body) return body.error
  try {
    return vipJson({ ok: true, food: foodView(await saveOwnFood(gate.viewer.userId, body.data)) })
  } catch (err) {
    return nutritionError(err, 'nutrition/foods')
  }
}
