import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse } from '@/lib/csv'
import { getVipSettings } from '@/lib/vip/settings'
import { cohortCsv, cohortReport } from '@/lib/admin/cohort-report'

export const dynamic = 'force-dynamic'

/** GET ?months=1..24 (default 12)[&format=csv] — first-order cohorts × months since. */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const tz = (await getVipSettings())['vip.timeZone']
  const months = Number.parseInt(sp.get('months') ?? '12', 10) || 12
  const rep = await cohortReport({ timeZone: tz, months })
  if (sp.get('format') === 'csv') return csvResponse(cohortCsv(rep), `customer-cohorts-${rep.window.from}-to-${rep.window.to}.csv`)
  return NextResponse.json(rep)
}
