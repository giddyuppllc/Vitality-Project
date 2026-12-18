import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { PricingError, PricingPartialError, applyPricing, loadPricingRows, pricingPatchSchema } from '@/lib/admin/pricing-grid'
import { pricingCsv } from '@/lib/admin/pricing-csv'

export const dynamic = 'force-dynamic'

async function admin() {
  const s = await getServerSession(authOptions)
  return s && s.user.role === 'ADMIN' ? s : null
}

/** GET /api/admin/pricing — every row; ?format=csv downloads the sheet. */
export async function GET(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const rows = await loadPricingRows()
  if (req.nextUrl.searchParams.get('format') === 'csv') {
    return new NextResponse(pricingCsv(rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="vitality-pricing-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      },
    })
  }
  return NextResponse.json({ rows }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * PATCH /api/admin/pricing — { rows: [...], dryRun? } applied in one
 * transaction. dryRun: true runs the same writes and rolls them back (the
 * sheet's "Review changes" preview); nothing is saved or audited.
 */
export async function PATCH(req: NextRequest) {
  const session = await admin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = pricingPatchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Some prices are not valid amounts.' }, { status: 400 })
  try {
    if (parsed.data.dryRun) {
      const preview = await applyPricing(parsed.data.rows, { dryRun: true })
      return NextResponse.json({ preview: true, ...preview })
    }
    const result = await applyPricing(parsed.data.rows, { actor: { userId: session.user.id, userEmail: session.user.email }, source: 'pricing sheet' })
    if (result.changed) {
      await logAudit({
        userId: session.user.id ?? undefined,
        userEmail: session.user.email ?? undefined,
        action: 'pricing.update',
        entityType: 'Product',
        metadata: JSON.stringify(result.changes.slice(0, 500)),
      }).catch(() => {})
    }
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof PricingError) return NextResponse.json({ error: err.message }, { status: 400 })
    if (err instanceof PricingPartialError) return NextResponse.json({ error: err.message, partial: true, ...err.partial }, { status: 500 })
    throw err
  }
}
