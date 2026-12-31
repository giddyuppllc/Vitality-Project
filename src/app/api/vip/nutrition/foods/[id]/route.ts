import { NextRequest } from 'next/server'
import { vipJson } from '@/lib/vip/access'
import { requireNutritionApi } from '@/lib/vip/nutrition/access'
import { nutritionError, nutritionRateLimit, readBody } from '@/lib/vip/nutrition/api'
import { deleteOwnFood, foodView, saveOwnFood } from '@/lib/vip/nutrition/foods'
import { foodSchema } from '@/lib/vip/nutrition/schemas'

export const dynamic = 'force-dynamic'

/** PATCH /api/vip/nutrition/foods/:id — edit one of the member's own foods. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const limited = nutritionRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readBody(req, foodSchema.omit({ id: true, published: true }))
  if ('error' in body) return body.error
  const { id } = await params
  try {
    return vipJson({ ok: true, food: foodView(await saveOwnFood(gate.viewer.userId, { ...body.data, id })) })
  } catch (err) {
    return nutritionError(err, 'nutrition/food')
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const { id } = await params
  try {
    await deleteOwnFood(gate.viewer.userId, id)
    return vipJson({ ok: true })
  } catch (err) {
    return nutritionError(err, 'nutrition/food')
  }
}
