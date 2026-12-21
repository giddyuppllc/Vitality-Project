import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'
import { findCustomersBySegment, type SegmentFilters } from '@/lib/segments'
import type { RFMCustomerSummary } from '@/lib/rfm-scoring'

export const SEGMENT_CSV_HEADERS = ['email', 'name', 'role', 'joined', 'paid_orders', 'lifetime_value_usd', 'last_paid_order']

/** Every customer in a saved segment, with paid-order totals. */
export async function segmentCustomersCsv(filters: SegmentFilters) {
  const { users } = await findCustomersBySegment(filters, { limit: 100_000, offset: 0 })
  const ids = users.map((u) => u.id)
  const agg = ids.length
    ? await prisma.order.groupBy({
        by: ['userId'],
        where: { userId: { in: ids }, paymentStatus: 'PAID' },
        _count: { _all: true },
        _sum: { total: true },
        _max: { createdAt: true },
      })
    : []
  const byUser = new Map(agg.map((a) => [a.userId, a]))
  return toCsv(
    users.map((u) => {
      const a = byUser.get(u.id)
      return {
        email: u.email,
        name: u.name ?? '',
        role: u.role,
        joined: u.createdAt.toISOString().slice(0, 10),
        paid_orders: a?._count._all ?? 0,
        lifetime_value_usd: ((a?._sum.total ?? 0) / 100).toFixed(2),
        last_paid_order: a?._max.createdAt ? a._max.createdAt.toISOString().slice(0, 10) : '',
      }
    }),
    SEGMENT_CSV_HEADERS,
  )
}

export const RFM_CSV_HEADERS = ['email', 'name', 'segment', 'recency', 'frequency', 'monetary', 'rfm_total', 'paid_orders', 'total_spent_usd', 'last_order']

export function rfmCsv(customers: RFMCustomerSummary[], segment?: string | null) {
  const rows = segment ? customers.filter((c) => c.score.segment === segment) : customers
  return toCsv(
    [...rows]
      .sort((a, b) => b.score.total - a.score.total || b.totalSpent - a.totalSpent)
      .map((c) => ({
        email: c.email,
        name: c.name ?? '',
        segment: c.score.segment,
        recency: c.score.recency,
        frequency: c.score.frequency,
        monetary: c.score.monetary,
        rfm_total: c.score.total,
        paid_orders: c.orderCount,
        total_spent_usd: (c.totalSpent / 100).toFixed(2),
        last_order: c.lastOrderAt.toISOString().slice(0, 10),
      })),
    RFM_CSV_HEADERS,
  )
}
