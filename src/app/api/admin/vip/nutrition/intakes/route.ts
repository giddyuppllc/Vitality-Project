import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { adminError, parseAdmin } from '@/lib/vip/fitness/admin-api'
import { updateIntake } from '@/lib/vip/nutrition/intake'
import { id, INTAKE_STATUSES } from '@/lib/vip/nutrition/schemas'

export const dynamic = 'force-dynamic'

const schema = z.object({ op: z.literal('intake.update'), id, status: z.enum(INTAKE_STATUSES).optional(), adminNotes: z.string().max(10_000).nullish() })

/** POST /api/admin/vip/nutrition/intakes — move an intake through the queue / keep coach notes. */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  try {
    const i = await updateIntake(d.id, { status: d.status, adminNotes: d.adminNotes })
    await logAudit({ userId: gate.userId, action: 'vip.nutrition.intake.update', entityType: 'VipNutritionIntake', entityId: i.id, metadata: { status: d.status, memberUserId: i.userId } })
    return NextResponse.json({ ok: true, id: i.id, status: i.status })
  } catch (err) {
    return adminError(err, 'nutrition/intakes')
  }
}
