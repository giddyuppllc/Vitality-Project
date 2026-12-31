import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { adminError, parseAdmin } from '@/lib/vip/fitness/admin-api'
import { cloneTemplateToMember, createPlanVersion, deactivatePlans, deleteTemplate, restorePlanVersion, saveTemplate } from '@/lib/vip/nutrition/plans'
import { dateStr, id, planSchema } from '@/lib/vip/nutrition/schemas'

export const dynamic = 'force-dynamic'

const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('template.upsert'), id: id.optional(), plan: planSchema }),
  z.object({ op: z.literal('template.delete'), id }),
  // Every save for a member is a NEW version that supersedes the active one.
  z.object({ op: z.literal('plan.create'), userId: id, plan: planSchema }),
  z.object({ op: z.literal('plan.clone'), userId: id, templateId: id, startDate: dateStr.nullish() }),
  z.object({ op: z.literal('plan.restore'), planId: id }),
  z.object({ op: z.literal('plan.deactivate'), userId: id }),
])

/** POST /api/admin/vip/nutrition/plans — plan templates + members' plan versions. */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  let entityId: string
  let meta: Record<string, unknown> = {}
  try {
    switch (d.op) {
      case 'template.upsert':
        entityId = (await saveTemplate({ ...d.plan, id: d.id }, gate.userId)).id
        break
      case 'template.delete':
        await deleteTemplate(d.id)
        entityId = d.id
        break
      case 'plan.create': {
        const p = await createPlanVersion(d.userId, d.plan, gate.userId)
        entityId = p.id
        meta = { memberUserId: d.userId, version: p.version }
        break
      }
      case 'plan.clone': {
        const p = await cloneTemplateToMember(d.templateId, d.userId, gate.userId, d.startDate)
        entityId = p.id
        meta = { memberUserId: d.userId, version: p.version, templateId: d.templateId }
        break
      }
      case 'plan.restore': {
        const p = await restorePlanVersion(d.planId, gate.userId)
        entityId = p.id
        meta = { memberUserId: p.userId, version: p.version, from: d.planId }
        break
      }
      case 'plan.deactivate':
        meta = { memberUserId: d.userId, count: await deactivatePlans(d.userId) }
        entityId = d.userId
        break
    }
  } catch (err) {
    return adminError(err, 'nutrition/plans')
  }
  await logAudit({ userId: gate.userId, action: `vip.nutrition.${d.op}`, entityType: 'VipNutritionPlan', entityId, metadata: meta })
  return NextResponse.json({ ok: true, id: entityId })
}
