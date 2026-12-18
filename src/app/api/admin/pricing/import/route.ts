import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { PricingError, PricingPartialError, applyPricing, loadPricingRows } from '@/lib/admin/pricing-grid'
import { csvToPatches } from '@/lib/admin/pricing-csv'

export const dynamic = 'force-dynamic'

/**
 * POST /api/admin/pricing/import  { csv, apply?: boolean }
 * apply false (default) → a preview of exactly what would change; nothing saved.
 * apply true → applied in one transaction (all or nothing) and audited.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = (await req.json().catch(() => null)) as { csv?: unknown; apply?: unknown } | null
  if (!body || typeof body.csv !== 'string' || body.csv.length > 2_000_000) {
    return NextResponse.json({ error: 'Attach a CSV file.' }, { status: 400 })
  }
  const rows = await loadPricingRows()
  const parsed = csvToPatches(body.csv, rows)
  if (parsed.errors.length) return NextResponse.json({ error: parsed.errors.slice(0, 20).join('\n'), ...parsed }, { status: 400 })

  if (body.apply !== true) {
    try {
      const preview = await applyPricing(parsed.patches, { dryRun: true })
      return NextResponse.json({ preview: true, unmatched: parsed.unmatched, ...preview })
    } catch (e) {
      if (e instanceof PricingError) return NextResponse.json({ error: e.message }, { status: 400 })
      throw e
    }
  }
  try {
    const result = await applyPricing(parsed.patches, { actor: { userId: session.user.id, userEmail: session.user.email }, source: 'pricing CSV import' })
    await logAudit({
      userId: session.user.id ?? undefined,
      userEmail: session.user.email ?? undefined,
      action: 'pricing.import',
      entityType: 'Product',
      metadata: JSON.stringify({ changed: result.changed, unmatched: parsed.unmatched.length }),
    }).catch(() => {})
    return NextResponse.json({ preview: false, unmatched: parsed.unmatched, ...result })
  } catch (e) {
    if (e instanceof PricingError) return NextResponse.json({ error: e.message }, { status: 400 })
    if (e instanceof PricingPartialError) return NextResponse.json({ error: e.message, partial: true, unmatched: parsed.unmatched, ...e.partial }, { status: 500 })
    throw e
  }
}
