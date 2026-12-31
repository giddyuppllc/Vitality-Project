import { NextRequest } from 'next/server'
import { z } from 'zod'
import { vipJson } from '@/lib/vip/access'
import { requireNutritionApi } from '@/lib/vip/nutrition/access'
import { memberToday, nutritionError, nutritionRateLimit, readBody } from '@/lib/vip/nutrition/api'
import { deleteEntry, updateEntry } from '@/lib/vip/nutrition/log'

export const dynamic = 'force-dynamic'

const schema = z.object({ quantity: z.number().finite().positive().max(100).optional(), slot: z.string().max(80).optional(), tz: z.string().max(64).optional() })

/** PATCH /api/vip/nutrition/entries/:id — change servings or meal slot (own entries only). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const limited = nutritionRateLimit(gate.viewer.userId)
  if (limited) return limited
  const body = await readBody(req, schema)
  if ('error' in body) return body.error
  const { id } = await params
  try {
    const entry = await updateEntry(gate.viewer.userId, id, body.data, await memberToday(gate.viewer.userId, body.data.tz))
    return vipJson({ ok: true, entry })
  } catch (err) {
    return nutritionError(err, 'nutrition/entry')
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireNutritionApi()
  if (gate.response) return gate.response
  const { id } = await params
  try {
    await deleteEntry(gate.viewer.userId, id, await memberToday(gate.viewer.userId))
    return vipJson({ ok: true })
  } catch (err) {
    return nutritionError(err, 'nutrition/entry')
  }
}
