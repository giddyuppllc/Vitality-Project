import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { adminError, parseAdmin } from '@/lib/vip/fitness/admin-api'
import { deleteMeal, saveMeal } from '@/lib/vip/nutrition/foods'
import { id, mealSchema } from '@/lib/vip/nutrition/schemas'

export const dynamic = 'force-dynamic'

const schema = z.discriminatedUnion('op', [mealSchema.extend({ op: z.literal('meal.upsert') }), z.object({ op: z.literal('meal.delete'), id })])

/** POST /api/admin/vip/nutrition/meals — meal templates (recipes) CRUD. */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  let entityId: string
  try {
    if (d.op === 'meal.upsert') {
      const { op: _op, ...input } = d
      void _op
      const m = await saveMeal(input)
      entityId = m.id
    } else {
      await deleteMeal(d.id)
      entityId = d.id
    }
  } catch (err) {
    return adminError(err, 'nutrition/meals')
  }
  await logAudit({ userId: gate.userId, action: `vip.nutrition.${d.op}`, entityType: 'VipNutritionMeal', entityId })
  return NextResponse.json({ ok: true, id: entityId })
}
