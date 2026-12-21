import { prisma } from '@/lib/prisma'
import { movementWhere, STOCK_REASON_LABELS, type MovementFilters } from '@/lib/stock-ledger'

/** Admin stock-movement list (/admin/stock) and its CSV export. */

export const MOVEMENTS_PAGE_SIZE = 50
/** CSV export ceiling — far above a year of this store's movements. */
const CSV_MAX = 20000

export async function listStockMovements(f: MovementFilters & { page?: number }) {
  const where = movementWhere(f)
  const page = Math.max(1, Math.floor(f.page ?? 1))
  const [rows, total, sums] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * MOVEMENTS_PAGE_SIZE,
      take: MOVEMENTS_PAGE_SIZE,
    }),
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.groupBy({ by: ['reason'], where, _sum: { delta: true }, _count: { _all: true } }),
  ])
  const orderIds = [...new Set(rows.map((r) => r.orderId).filter((x): x is string => !!x))]
  const orders = orderIds.length
    ? await prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true } })
    : []
  const orderNumber = new Map(orders.map((o) => [o.id, o.orderNumber]))
  const unitsIn = sums.reduce((s, r) => s + Math.max(0, r._sum.delta ?? 0), 0)
  const unitsOut = sums.reduce((s, r) => s + Math.min(0, r._sum.delta ?? 0), 0)
  return {
    rows: rows.map((r) => ({ ...r, orderNumber: r.orderId ? orderNumber.get(r.orderId) ?? null : null })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / MOVEMENTS_PAGE_SIZE)),
    stats: {
      byReason: Object.fromEntries(sums.map((r) => [r.reason, { count: r._count._all, units: r._sum.delta ?? 0 }])),
      unitsIn,
      unitsOut,
    },
  }
}

export async function stockMovementsCsvRows(f: MovementFilters) {
  const rows = await prisma.stockMovement.findMany({
    where: movementWhere(f),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: CSV_MAX,
  })
  const orderIds = [...new Set(rows.map((r) => r.orderId).filter((x): x is string => !!x))]
  const orders = orderIds.length
    ? await prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true } })
    : []
  const orderNumber = new Map(orders.map((o) => [o.id, o.orderNumber]))
  return rows.map((r) => ({
    date: r.createdAt.toISOString(),
    product: r.productName,
    size: r.variantName ?? '',
    change: r.delta,
    level_after: r.resultingLevel,
    reason: STOCK_REASON_LABELS[r.reason],
    note: r.note ?? '',
    order: r.orderId ? orderNumber.get(r.orderId) ?? r.orderId : '',
    by: r.actorEmail ?? (r.reason === 'SALE' ? 'checkout' : ''),
    product_id: r.productId,
    size_id: r.variantId ?? '',
  }))
}

export const STOCK_CSV_HEADERS = ['date', 'product', 'size', 'change', 'level_after', 'reason', 'note', 'order', 'by', 'product_id', 'size_id']

/** Pending back-in-stock signups, per product (admin counts). */
export async function waitingSignupCounts(productIds?: string[]) {
  const rows = await prisma.restockSignup.groupBy({
    by: ['productId'],
    where: { notifiedAt: null, cancelledAt: null, ...(productIds ? { productId: { in: productIds } } : {}) },
    _count: { _all: true },
  })
  return new Map(rows.map((r) => [r.productId, r._count._all]))
}

/** Back-in-stock waiting list for the admin: one line per size with pending signups, most wanted first. */
export async function listRestockWaiting() {
  const groups = await prisma.restockSignup.groupBy({
    by: ['productId', 'targetId'],
    where: { notifiedAt: null, cancelledAt: null },
    _count: { _all: true },
    _min: { requestedAt: true },
  })
  if (groups.length === 0) return []
  const [products, variants] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: [...new Set(groups.map((g) => g.productId))] } }, select: { id: true, name: true, inventory: true, status: true } }),
    prisma.productVariant.findMany({ where: { id: { in: groups.map((g) => g.targetId) } }, select: { id: true, name: true, inventory: true } }),
  ])
  const p = new Map(products.map((x) => [x.id, x]))
  const v = new Map(variants.map((x) => [x.id, x]))
  return groups
    .map((g) => {
      const size = v.get(g.targetId)
      const product = p.get(g.productId)
      return {
        productId: g.productId,
        productName: product?.name ?? '(deleted product)',
        productStatus: product?.status ?? null,
        sizeName: size?.name ?? null,
        inventory: size ? size.inventory : product?.inventory ?? 0,
        waiting: g._count._all,
        since: g._min.requestedAt,
      }
    })
    .sort((a, b) => b.waiting - a.waiting || a.productName.localeCompare(b.productName))
}
