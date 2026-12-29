import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { toCsv, csvResponse } from '@/lib/csv'
import { EXPORT_HEADERS, EXPORT_KINDS, exportRows, type ExportKind } from '@/lib/admin/data-exports'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/exports?kind=customers|members|products|discount-usage&from=YYYY-MM-DD&to=YYYY-MM-DD
 * CSV download, admin only. Retail data only (lib/admin/data-exports). Audited.
 */
export async function GET(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const kind = sp.get('kind') as ExportKind | null
  if (!kind || !EXPORT_KINDS.includes(kind)) return NextResponse.json({ error: 'Unknown export' }, { status: 400 })
  const range = { from: sp.get('from') ?? '', to: sp.get('to') ?? '' }
  const rows = await exportRows(kind, range)
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'export.download', entityType: 'Export', entityId: kind, metadata: { ...range, rows: rows.length } })
  const res = csvResponse(toCsv(rows, EXPORT_HEADERS[kind]), `vitality-${kind}-${new Date().toISOString().slice(0, 10)}.csv`)
  res.headers.set('Cache-Control', 'no-store')
  return res
}
