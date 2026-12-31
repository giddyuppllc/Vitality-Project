import { NextRequest } from 'next/server'
import { z } from 'zod'
import { vipJson } from '@/lib/vip/access'
import { requireNutritionApi } from '@/lib/vip/nutrition/access'
import { memberToday, nutritionError, nutritionRateLimit, readBody } from '@/lib/vip/nutrition/api'
import { addEntry, assertEditableDate } from '@/lib/vip/nutrition/log'
import { dateStr, id } from '@/lib/vip/nutrition/schemas'

export const dynamic = 'force-dynamic'

const qty = z.number().finite().positive().max(100)
const g = z.number().finite().min(0).max(2000).nullish()
const common = { date: dateStr, tz: z.string().max(64).optional(), slot: z.string().max(80).default('Meal') }
const schema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('food'), foodId: id, quantity: qty, ...common }),
  z.object({ kind: z.literal('meal'), mealId: id, quantity: qty, ...common }),
  z.object({ kind: z.literal('quick'), name: z.string().max(160).nullish(), kcal: z.number().finite().min(0).max(20_000), protein: g, carbs: g, fat: g, ...common }),
])

/** POST /api/vip/nutrition/entries — log a food, a meal template, or quick-add macros. */
export async function POST(req: NextRequest) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const limited = nutritionRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readBody(req, schema)
  if ('error' in body) return body.error
  const { date, tz, ...d } = body.data
  try {
    assertEditableDate(date, await memberToday(gate.viewer.userId, tz))
    const entry = await addEntry(gate.viewer.userId, date, d)
    return vipJson({ ok: true, entry })
  } catch (err) {
    return nutritionError(err, 'nutrition/entries')
  }
}
