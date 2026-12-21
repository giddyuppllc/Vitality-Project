import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse } from '@/lib/csv'
import { listRegionInterest, regionInterestCsv, regionInterestSummary } from '@/lib/admin/region-interest'

export const dynamic = 'force-dynamic'

/** GET ?country=&format=csv — shipping-region interest signups. */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const country = sp.get('country')
  if (sp.get('format') === 'csv') {
    return csvResponse(await regionInterestCsv({ country }), `shipping-interest-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  const [summary, rows] = await Promise.all([regionInterestSummary(), listRegionInterest({ country })])
  return NextResponse.json({ ...summary, rows })
}
