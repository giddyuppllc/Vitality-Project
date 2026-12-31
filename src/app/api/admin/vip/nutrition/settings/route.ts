import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { parseAdmin } from '@/lib/vip/fitness/admin-api'
import { getNutritionTiers, NUTRITION_LEVELS, NUTRITION_TIERS_KEY, setNutritionTiers } from '@/lib/vip/nutrition/access'

export const dynamic = 'force-dynamic'

/** GET /api/admin/vip/nutrition/settings — which levels include nutrition. */
export async function GET() {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  return NextResponse.json({ tiers: await getNutritionTiers() })
}

const schema = z.object({ tiers: z.array(z.enum(NUTRITION_LEVELS)).max(3) })

export async function PUT(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const before = await getNutritionTiers()
  const tiers = await setNutritionTiers(body.data.tiers)
  await logAudit({ userId: gate.userId, action: 'vip.nutrition.settings', entityType: 'SiteSetting', entityId: NUTRITION_TIERS_KEY, metadata: { before, after: tiers } })
  return NextResponse.json({ ok: true, tiers })
}
