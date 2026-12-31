import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { adminError, parseAdmin } from '@/lib/vip/fitness/admin-api'
import { deleteLibraryFood, foodView, importLibraryFoods, listLibraryFoods, saveLibraryFood } from '@/lib/vip/nutrition/foods'
import { foodsToCsv, parseFoodCsv } from '@/lib/vip/nutrition/csv'
import { foodSchema, id } from '@/lib/vip/nutrition/schemas'

export const dynamic = 'force-dynamic'

/** GET /api/admin/vip/nutrition/foods[?format=csv][&q=] — the team's food library (JSON or a CSV download). */
export async function GET(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const foods = await listLibraryFoods(req.nextUrl.searchParams.get('q') ?? undefined, 10_000)
  if (req.nextUrl.searchParams.get('format') === 'csv') {
    await logAudit({ userId: gate.userId, action: 'vip.nutrition.food.export', entityType: 'VipNutritionFood', metadata: { count: foods.length } })
    return new NextResponse(foodsToCsv(foods), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="food-library-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    })
  }
  return NextResponse.json({ foods: foods.map(foodView) })
}

const schema = z.discriminatedUnion('op', [
  foodSchema.extend({ op: z.literal('food.upsert') }),
  z.object({ op: z.literal('food.delete'), id }),
  z.object({ op: z.literal('food.import'), csv: z.string().min(1).max(2_000_000) }),
])

/** POST — food library CRUD + CSV import (same name + brand updates the existing food). */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  try {
    if (d.op === 'food.upsert') {
      const { op: _op, ...input } = d
      void _op
      const f = await saveLibraryFood(input)
      await logAudit({ userId: gate.userId, action: `vip.nutrition.${d.op}`, entityType: 'VipNutritionFood', entityId: f.id, metadata: { name: f.name } })
      return NextResponse.json({ ok: true, id: f.id })
    }
    if (d.op === 'food.delete') {
      await deleteLibraryFood(d.id)
      await logAudit({ userId: gate.userId, action: `vip.nutrition.${d.op}`, entityType: 'VipNutritionFood', entityId: d.id })
      return NextResponse.json({ ok: true, id: d.id })
    }
    const parsed = parseFoodCsv(d.csv)
    const r = parsed.foods.length ? await importLibraryFoods(parsed.foods) : { created: 0, updated: 0 }
    await logAudit({ userId: gate.userId, action: 'vip.nutrition.food.import', entityType: 'VipNutritionFood', metadata: { ...r, errors: parsed.errors.length } })
    return NextResponse.json({ ok: true, ...r, errors: parsed.errors.slice(0, 50) })
  } catch (err) {
    return adminError(err, 'nutrition/foods')
  }
}
