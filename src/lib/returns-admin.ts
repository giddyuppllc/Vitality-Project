import type { Prisma, ReturnStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export { RETURN_REASONS, RETURN_STATUS_LABEL } from '@/lib/returns'

/** Admin returns queue filters, shared by /admin/returns and its CSV. */
export const RETURN_STATUSES: ReturnStatus[] = ['REQUESTED', 'APPROVED', 'RECEIVED', 'REFUNDED', 'REJECTED', 'CLOSED']
export const OPEN_RETURN_STATUSES: ReturnStatus[] = ['REQUESTED', 'APPROVED', 'RECEIVED']

/** status: a ReturnStatus, 'open' (default view), or 'all'. q: order number or email. */
export async function returnsWhere(f: { status?: string | null; q?: string | null }): Promise<Prisma.ReturnRequestWhereInput> {
  const status = f.status ?? 'open'
  const q = (f.q ?? '').trim().slice(0, 120)
  const where: Prisma.ReturnRequestWhereInput = {}
  if (status === 'open') where.status = { in: OPEN_RETURN_STATUSES }
  else if (RETURN_STATUSES.includes(status as ReturnStatus)) where.status = status as ReturnStatus
  if (q) {
    // Order numbers live on Order (plain id here, no relation), so resolve them first.
    const orders = await prisma.order.findMany({ where: { orderNumber: { contains: q, mode: 'insensitive' } }, select: { id: true }, take: 200 })
    where.OR = [{ email: { contains: q, mode: 'insensitive' } }, { orderId: { in: orders.map((o) => o.id) } }]
  }
  return where
}

export const returnStatusVariant = (s: ReturnStatus): 'warning' | 'info' | 'success' | 'danger' | 'default' =>
  s === 'REQUESTED' ? 'warning' : s === 'APPROVED' || s === 'RECEIVED' ? 'info' : s === 'REFUNDED' ? 'success' : s === 'REJECTED' ? 'danger' : 'default'
