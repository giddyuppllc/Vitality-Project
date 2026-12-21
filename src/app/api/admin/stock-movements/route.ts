import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse, toCsv } from '@/lib/csv'
import { listStockMovements, STOCK_CSV_HEADERS, stockMovementsCsvRows } from '@/lib/admin/stock-movements'

export const dynamic = 'force-dynamic'

/**
 * GET ?q=&reason=&from=YYYY-MM-DD&to=YYYY-MM-DD&productId=&page=&format=csv
 * The stock ledger, newest first. format=csv exports every matching row.
 */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const f = {
    q: sp.get('q') ?? undefined,
    reason: sp.get('reason') ?? undefined,
    from: sp.get('from') ?? undefined,
    to: sp.get('to') ?? undefined,
    productId: sp.get('productId') ?? undefined,
  }
  if (sp.get('format') === 'csv') {
    return csvResponse(toCsv(await stockMovementsCsvRows(f), STOCK_CSV_HEADERS), `stock-movements-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  return NextResponse.json(await listStockMovements({ ...f, page: Number.parseInt(sp.get('page') ?? '1', 10) || 1 }))
}
