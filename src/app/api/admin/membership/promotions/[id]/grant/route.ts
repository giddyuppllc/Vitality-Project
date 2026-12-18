import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { AdjustmentError } from '@/lib/admin/account-adjust'
import { runPromotionGrant } from '@/lib/admin/promotions-admin'

export const dynamic = 'force-dynamic'

/**
 * POST { apply?: boolean } — a GRANT promotion. Without apply: who it would
 * reach (nothing changes). With apply: each member gets it once, ever.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const body = (await req.json().catch(() => ({}))) as { apply?: unknown }
  const apply = body?.apply === true
  try {
    const result = await runPromotionGrant(id, { adminId: admin.id, adminEmail: admin.email, dryRun: !apply })
    if (apply) {
      await logAudit({ userId: admin.id, userEmail: admin.email, action: 'promotion.grant', entityType: 'Promotion', entityId: id, metadata: { count: result.count, applied: result.applied, duplicates: result.duplicates, failed: result.failed.length } })
    }
    return NextResponse.json(result)
  } catch (e) {
    if (e instanceof AdjustmentError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
}
