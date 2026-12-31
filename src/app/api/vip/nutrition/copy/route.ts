import { NextRequest } from 'next/server'
import { z } from 'zod'
import { vipJson } from '@/lib/vip/access'
import { requireNutritionApi } from '@/lib/vip/nutrition/access'
import { memberToday, nutritionError, nutritionRateLimit, readBody } from '@/lib/vip/nutrition/api'
import { assertEditableDate, copyDay } from '@/lib/vip/nutrition/log'
import { dateStr } from '@/lib/vip/nutrition/schemas'
import { addDays } from '@/lib/vip/fitness/dates'

export const dynamic = 'force-dynamic'

const schema = z.object({ to: dateStr, from: dateStr.optional(), tz: z.string().max(64).optional() })

/** POST /api/vip/nutrition/copy — copy a day's entries (default: the day before) onto `to`. */
export async function POST(req: NextRequest) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const limited = nutritionRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readBody(req, schema)
  if ('error' in body) return body.error
  const { to, tz } = body.data
  const from = body.data.from ?? addDays(to, -1)
  try {
    assertEditableDate(to, await memberToday(gate.viewer.userId, tz))
    const copied = await copyDay(gate.viewer.userId, from, to)
    return vipJson({ ok: true, copied })
  } catch (err) {
    return nutritionError(err, 'nutrition/copy')
  }
}
