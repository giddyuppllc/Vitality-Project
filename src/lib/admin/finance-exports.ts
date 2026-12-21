import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'
import { localDay } from '@/lib/vip/engagement'
import { SOLD, type ReportRange } from '@/lib/admin/sales-report'

/**
 * Accounting exports for /admin/reports, over the same date range (store
 * time-zone days) as the sales report.
 *
 *  refunds  — every refund recorded in the range (by the day it was recorded).
 *  tax      — sales (SOLD payment statuses) placed in the range, by ship-to
 *             state: orders, taxable subtotal (subtotal − discount − points,
 *             the same base checkout taxes) and tax collected.
 */

const DAY = 86_400_000
const usd = (c: number) => (c / 100).toFixed(2)
const window = (r: ReportRange) => ({ gte: new Date(Date.parse(`${r.from}T00:00:00Z`) - DAY), lte: new Date(Date.parse(`${r.to}T23:59:59Z`) + DAY) })
const inRange = (d: Date, r: ReportRange) => {
  const day = localDay(d, r.timeZone)
  return day >= r.from && day <= r.to
}

export const REFUND_CSV_HEADERS = ['date', 'order_number', 'customer_email', 'amount_usd', 'method', 'status', 'reason', 'processed_at'] as const

export async function refundRows(r: ReportRange) {
  const rows = await prisma.refund.findMany({
    where: { createdAt: window(r) },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true, processedAt: true, amount: true, method: true, status: true, reason: true, order: { select: { orderNumber: true, email: true } } },
  })
  return rows.filter((x) => inRange(x.createdAt, r))
}

export async function refundsCsv(r: ReportRange): Promise<string> {
  const rows = await refundRows(r)
  return toCsv(
    rows.map((x) => ({
      date: localDay(x.createdAt, r.timeZone),
      order_number: x.order.orderNumber,
      customer_email: x.order.email,
      amount_usd: usd(x.amount),
      method: x.method === 'STORE_CREDIT' ? 'store credit' : x.method === 'MANUAL' ? 'recorded manually' : 'original payment',
      status: x.status.toLowerCase(),
      reason: x.reason ?? '',
      processed_at: x.processedAt ? x.processedAt.toISOString() : '',
    })),
    [...REFUND_CSV_HEADERS],
  )
}

export type TaxStateRow = { state: string; orders: number; taxable: number; shipping: number; tax: number; total: number }

export async function taxByState(r: ReportRange): Promise<TaxStateRow[]> {
  const orders = await prisma.order.findMany({
    where: { paymentStatus: { in: SOLD }, createdAt: window(r) },
    select: { createdAt: true, subtotal: true, discount: true, loyaltyPointsUsed: true, shipping: true, tax: true, total: true, shippingAddress: { select: { state: true, country: true } } },
  })
  const by = new Map<string, TaxStateRow>()
  for (const o of orders) {
    if (!inRange(o.createdAt, r)) continue
    const a = o.shippingAddress
    const state = !a ? 'No ship-to address' : a.country && a.country !== 'US' ? `${a.country} (outside US)` : (a.state || 'Unknown').trim().toUpperCase()
    const row = by.get(state) ?? { state, orders: 0, taxable: 0, shipping: 0, tax: 0, total: 0 }
    row.orders += 1
    row.taxable += Math.max(0, o.subtotal - o.discount - o.loyaltyPointsUsed)
    row.shipping += o.shipping
    row.tax += o.tax
    row.total += o.total
    by.set(state, row)
  }
  return [...by.values()].sort((a, b) => b.tax - a.tax || b.taxable - a.taxable || a.state.localeCompare(b.state))
}

export async function taxCsv(r: ReportRange): Promise<string> {
  const rows = await taxByState(r)
  return toCsv(
    rows.map((x) => ({ state: x.state, orders: x.orders, taxable_subtotal_usd: usd(x.taxable), shipping_usd: usd(x.shipping), tax_collected_usd: usd(x.tax), order_total_usd: usd(x.total) })),
    ['state', 'orders', 'taxable_subtotal_usd', 'shipping_usd', 'tax_collected_usd', 'order_total_usd'],
  )
}
