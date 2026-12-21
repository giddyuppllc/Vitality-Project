import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse } from '@/lib/csv'
import { abandonedCartsCsv, listAbandonedCarts } from '@/lib/admin/abandoned-carts'

export const dynamic = 'force-dynamic'

/** GET ?days=30&format=csv — abandoned carts + recovery stats. */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const days = Number.parseInt(sp.get('days') ?? '30', 10) || 30
  const { carts, stats } = await listAbandonedCarts({ days })
  if (sp.get('format') === 'csv') {
    return csvResponse(abandonedCartsCsv(carts), `abandoned-carts-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  return NextResponse.json({ carts, stats })
}
