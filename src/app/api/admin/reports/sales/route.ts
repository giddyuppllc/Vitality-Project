import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse } from '@/lib/csv'
import { getVipSettings } from '@/lib/vip/settings'
import { resolveRange, salesReport, salesReportCsv } from '@/lib/admin/sales-report'

export const dynamic = 'force-dynamic'

/** GET ?from=YYYY-MM-DD&to=YYYY-MM-DD[&format=csv&view=day|product|category] */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const tz = (await getVipSettings())['vip.timeZone']
  const rep = await salesReport(resolveRange(sp.get('from'), sp.get('to'), tz))
  if (sp.get('format') === 'csv') {
    const v = sp.get('view')
    const view = v === 'product' || v === 'category' ? v : 'day'
    return csvResponse(salesReportCsv(rep, view), `sales-by-${view}-${rep.range.from}-to-${rep.range.to}.csv`)
  }
  return NextResponse.json(rep)
}
