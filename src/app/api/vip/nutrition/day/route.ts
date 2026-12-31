import { NextRequest } from 'next/server'
import { z } from 'zod'
import { vipJson } from '@/lib/vip/access'
import { requireNutritionApi } from '@/lib/vip/nutrition/access'
import { memberToday, nutritionError, nutritionRateLimit, readBody } from '@/lib/vip/nutrition/api'
import { assertEditableDate, dayLog, saveDay } from '@/lib/vip/nutrition/log'
import { dateStr } from '@/lib/vip/nutrition/schemas'
import { isValidDate } from '@/lib/vip/fitness/dates'

export const dynamic = 'force-dynamic'

/** GET /api/vip/nutrition/day?date=YYYY-MM-DD — the signed-in member's own day (entries, totals, targets). */
export async function GET(req: NextRequest) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const raw = req.nextUrl.searchParams.get('date')
  const date = raw && isValidDate(raw) ? raw : await memberToday(gate.viewer.userId)
  return vipJson(await dayLog(gate.viewer.userId, date))
}

const schema = z.object({
  date: dateStr,
  tz: z.string().max(64).optional(),
  waterMl: z.number().finite().min(0).max(20_000).nullish(),
  notes: z.string().max(2000).nullish(),
  trainingDay: z.boolean().nullish(),
})

/** PUT — water, notes and the training-day switch for one day. */
export async function PUT(req: NextRequest) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const limited = nutritionRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readBody(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  try {
    assertEditableDate(d.date, await memberToday(gate.viewer.userId, d.tz))
    const day = await saveDay(gate.viewer.userId, d.date, { waterMl: d.waterMl, notes: d.notes, trainingDay: d.trainingDay })
    return vipJson({ ok: true, day })
  } catch (err) {
    return nutritionError(err, 'nutrition/day')
  }
}
