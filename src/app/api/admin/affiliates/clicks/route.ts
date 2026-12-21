import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse } from '@/lib/csv'
import { clickFilters, clickStats, clicksByAffiliate, clicksCsv, listClicks } from '@/lib/admin/affiliate-clicks'

export const dynamic = 'force-dynamic'

/** GET ?affiliateId=&converted=yes|no&days=7|30|90|365&page=&format=csv */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const f = clickFilters(sp)
  if (sp.get('format') === 'csv') {
    return csvResponse(await clicksCsv(f), `affiliate-clicks-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  const page = Number.parseInt(sp.get('page') ?? '1', 10) || 1
  const [stats, byAffiliate, log] = await Promise.all([clickStats(f), clicksByAffiliate(f), listClicks({ ...f, page })])
  return NextResponse.json({ stats, byAffiliate, ...log })
}
