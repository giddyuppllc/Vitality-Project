import type { OrderStatus, PaymentStatus, Prisma } from '@prisma/client'
import { parseDateOnly } from '@/lib/admin/date-range'

/**
 * One definition of the admin order-list filters, shared by /admin/orders,
 * its CSV export and the packing-slip printer, so "Export CSV" exports
 * exactly what the list shows.
 */
export const ORDER_STATUSES: OrderStatus[] = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED']
export const PAYMENT_STATUSES: PaymentStatus[] = ['UNPAID', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED']

export type OrderFilters = {
  q: string
  status?: OrderStatus
  payment?: PaymentStatus
  channel?: 'WHOLESALE'
  from: string
  to: string
  /** Column sort (default: newest first). */
  sort: OrderSort
  dir: 'asc' | 'desc'
}

export const ORDER_SORTS = ['date', 'total', 'status', 'customer'] as const
export type OrderSort = (typeof ORDER_SORTS)[number]

type Getter = { get(k: string): string | null }

export function parseOrderFilters(sp: Getter | Record<string, string | undefined>): OrderFilters {
  const get = (k: string) => ('get' in sp && typeof sp.get === 'function' ? (sp as Getter).get(k) : (sp as Record<string, string | undefined>)[k]) ?? null
  const from = get('from') ?? ''
  const to = get('to') ?? ''
  return {
    q: (get('q') ?? '').trim().slice(0, 120),
    status: ORDER_STATUSES.find((s) => s === get('status')),
    payment: PAYMENT_STATUSES.find((s) => s === get('payment')),
    channel: get('channel') === 'WHOLESALE' ? 'WHOLESALE' : undefined,
    from: parseDateOnly(from) ? from : '',
    to: parseDateOnly(to) ? to : '',
    sort: ORDER_SORTS.find((x) => x === get('sort')) ?? 'date',
    dir: get('dir') === 'asc' ? 'asc' : 'desc',
  }
}

/** Prisma orderBy for the chosen column; ties fall back to newest first. */
export function orderOrderBy(f: Pick<OrderFilters, 'sort' | 'dir'>): Prisma.OrderOrderByWithRelationInput[] {
  const dir = f.dir
  switch (f.sort) {
    case 'total':
      return [{ total: dir }, { createdAt: 'desc' }]
    case 'status':
      return [{ status: dir }, { createdAt: 'desc' }]
    case 'customer':
      return [{ email: dir }, { createdAt: 'desc' }]
    default:
      return [{ createdAt: dir }, { id: dir }]
  }
}

/** The sort a column header links to: same column flips direction, a new one starts at its natural order. */
export function nextSort(f: Pick<OrderFilters, 'sort' | 'dir'>, col: OrderSort): { sort: OrderSort; dir: 'asc' | 'desc' } {
  if (f.sort === col) return { sort: col, dir: f.dir === 'asc' ? 'desc' : 'asc' }
  return { sort: col, dir: col === 'customer' || col === 'status' ? 'asc' : 'desc' }
}

export function orderWhere(f: OrderFilters): Prisma.OrderWhereInput {
  const from = parseDateOnly(f.from)
  const to = parseDateOnly(f.to, { endOfDay: true })
  return {
    ...(f.status ? { status: f.status } : {}),
    ...(f.payment ? { paymentStatus: f.payment } : {}),
    ...(f.channel ? { salesChannel: f.channel } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(f.q
      ? {
          OR: [
            { orderNumber: { contains: f.q, mode: 'insensitive' } },
            { email: { contains: f.q, mode: 'insensitive' } },
            { user: { name: { contains: f.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  }
}

export function isFiltered(f: OrderFilters) {
  return Boolean(f.q || f.status || f.payment || f.channel || f.from || f.to)
}

/** Query-string form of the filters (for links: export, pagination). */
export function orderFilterParams(f: OrderFilters): Record<string, string> {
  const out: Record<string, string> = {}
  if (f.q) out.q = f.q
  if (f.status) out.status = f.status
  if (f.payment) out.payment = f.payment
  if (f.channel) out.channel = f.channel
  if (f.from) out.from = f.from
  if (f.to) out.to = f.to
  if (f.sort && (f.sort !== 'date' || f.dir === 'asc')) {
    out.sort = f.sort
    out.dir = f.dir
  }
  return out
}

/** Comma-separated cuid list from ?ids=, de-duplicated and capped. */
export function parseIds(raw: string | null | undefined, max = 200): string[] {
  if (!raw) return []
  return [...new Set(raw.split(',').map((s) => s.trim()).filter((s) => /^[a-z0-9_-]{6,40}$/i.test(s)))].slice(0, max)
}
