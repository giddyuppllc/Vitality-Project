import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { parseAdmin } from '@/lib/vip/fitness/admin-api'
import { ALLOWANCE_MAX, COPY_MAX, getCoachingSettings, saveCoachingSettings } from '@/lib/vip/coaching/settings'

export const dynamic = 'force-dynamic'

/** GET /api/admin/vip/coaching/settings */
export async function GET() {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  return NextResponse.json({ settings: await getCoachingSettings() })
}

const perTier = <T extends z.ZodTypeAny>(t: T) => z.object({ CLUB: t.optional(), PLUS: t.optional(), PREMIUM: t.optional() }).optional()
const copy = z.string().max(COPY_MAX).optional()

const schema = z.object({
  allowance: perTier(z.number().int().min(0).max(ALLOWANCE_MAX)),
  extraContact: perTier(z.boolean()),
  program: perTier(z.boolean()),
  copy: z.object({ callsIntro: copy, extraNote: copy, planIntro: copy, wellnessNote: copy }).optional(),
})

/** PUT /api/admin/vip/coaching/settings — per-level allowances, extra-call contact, custom-program eligibility, copy. */
export async function PUT(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const before = await getCoachingSettings()
  await saveCoachingSettings(body.data)
  const after = await getCoachingSettings()
  await logAudit({ userId: gate.userId, action: 'vip.coaching.settings', entityType: 'SiteSetting', entityId: 'vip.coaching', metadata: { before: { allowance: before.allowance, extraContact: before.extraContact, program: before.program }, after: { allowance: after.allowance, extraContact: after.extraContact, program: after.program } } })
  return NextResponse.json({ ok: true, settings: after })
}
