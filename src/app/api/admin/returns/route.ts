import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse, toCsv } from '@/lib/csv'
import { RETURN_REASONS, returnsWhere } from '@/lib/returns-admin'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

/** GET ?status=&q= — the returns queue as CSV (same filters as /admin/returns). */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const where = await returnsWhere({ status: sp.get('status'), q: sp.get('q') })
  const rows = await prisma.returnRequest.findMany({ where, orderBy: { createdAt: 'desc' }, include: { items: true }, take: 5000 })
  const orders = await prisma.order.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.orderId))] } }, select: { id: true, orderNumber: true } })
  const num = new Map(orders.map((o) => [o.id, o.orderNumber]))
  const csv = toCsv(
    rows.map((r) => ({
      requested_at: r.createdAt.toISOString(),
      order_number: num.get(r.orderId) ?? '',
      email: r.email,
      status: r.status,
      reason: RETURN_REASONS[r.reason],
      units: r.items.reduce((s, i) => s + i.quantity, 0),
      restocked: r.restocked ? 'yes' : 'no',
      customer_note: r.note ?? '',
      admin_note: r.adminNote ?? '',
    })),
    ['requested_at', 'order_number', 'email', 'status', 'reason', 'units', 'restocked', 'customer_note', 'admin_note'],
  )
  return csvResponse(csv, 'returns.csv')
}
