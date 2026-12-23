import { NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { connection, disconnect } from '@/lib/quickbooks/connection'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'

/**
 * POST — revoke and forget the QuickBooks connection. Card payment disappears
 * from the site with it; card members fall back to Zelle renewal invoices
 * (cron/membership-monthly) until it is connected again. Saved cards stay on
 * the members' QuickBooks customers.
 */
export async function POST() {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const before = await connection().catch(() => null)
  const r = await disconnect()
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: 'quickbooks.disconnect',
    entityType: 'IntegrationToken',
    entityId: 'quickbooks',
    metadata: { realmId: before?.realmId ?? null, companyName: before?.companyName ?? null, revoked: r.revoked },
  })
  return NextResponse.json({ ok: true, ...r })
}
