import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse } from '@/lib/csv'
import { getVipSettings } from '@/lib/vip/settings'
import { resolveRange } from '@/lib/admin/sales-report'
import { refundsCsv } from '@/lib/admin/finance-exports'

export const dynamic = 'force-dynamic'

/** GET ?from=YYYY-MM-DD&to=YYYY-MM-DD — refunds recorded in the range, as CSV. */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const tz = (await getVipSettings())['vip.timeZone']
  const range = resolveRange(sp.get('from'), sp.get('to'), tz)
  return csvResponse(await refundsCsv(range), `refunds-${range.from}-to-${range.to}.csv`)
}
