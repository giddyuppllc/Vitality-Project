import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { PAID_TIERS } from '@/lib/membership-tiers'
import { AdjustmentError, adjustmentSchema, applyBulkAdjustment, idemKey } from '@/lib/admin/account-adjust'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'

const schema = z.object({
  tiers: z.array(z.enum(PAID_TIERS)).min(1, 'Pick at least one tier'),
  key: idemKey,
  apply: z.boolean().optional(),
  adjustment: adjustmentSchema,
})

/**
 * POST — the same adjustment for every ACTIVE member of the chosen tiers.
 * Without apply: preview (count + who); with apply: each member once
 * (re-sending the same key only finishes members not yet done).
 */
export async function POST(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  const { tiers, key, apply, adjustment } = parsed.data
  try {
    const result = await applyBulkAdjustment({ tiers, key: `bulk:${key}`, input: adjustment, adminId: admin.id, adminEmail: admin.email, dryRun: !apply })
    if (apply) {
      await logAudit({ userId: admin.id, userEmail: admin.email, action: 'account.adjust.bulk', entityType: 'MembershipTier', entityId: tiers.join(','), metadata: { key, adjustment, count: result.count, applied: result.applied, duplicates: result.duplicates, failed: result.failed } })
    }
    return NextResponse.json(result)
  } catch (e) {
    if (e instanceof AdjustmentError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
}
