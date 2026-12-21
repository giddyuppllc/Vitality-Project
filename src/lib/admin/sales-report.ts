import type { PaymentStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'
import { localDay } from '@/lib/vip/engagement'

/**
 * Sales reports for /admin/reports: by day, by product, by category, over a
 * date range of the store's own days (vip.timeZone setting — the business's
 * time zone — so an evening order lands on the right day, not UTC's).
 *
 * A sale = an order whose payment was confirmed (PAID, or PAID then partly
 * refunded). Membership and training invoices are left out of product and
 * category figures (they have no product lines worth counting) but are in
 * the daily totals, flagged separately as "memberships". Refunds are counted
 * on the day they were recorded.
 */
export const SOLD: PaymentStatus[] = ['PAID', 'PARTIALLY_REFUNDED']
const DAY = 86_400_000
const MAX_DAYS = 400

export type ReportRange = { from: string; to: string; timeZone: string }

const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))

export function resolveRange(fromRaw: string | null | undefined, toRaw: string | null | undefined, timeZone: string, now = new Date()): ReportRange {
  const today = localDay(now, timeZone)
  let to = isDay(toRaw) ? toRaw : today
  let from = isDay(fromRaw) ? fromRaw : localDay(new Date(Date.parse(`${to}T12:00:00Z`) - 29 * DAY), 'UTC')
  if (from > to) [from, to] = [to, from]
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY
  if (span > MAX_DAYS) from = localDay(new Date(Date.parse(`${to}T12:00:00Z`) - MAX_DAYS * DAY), 'UTC')
  return { from, to, timeZone }
}

/** Every yyyy-mm-dd from..to inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += DAY) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

/** UTC window that surely contains the local days (±1 day), narrowed in JS. */
function utcWindow(r: ReportRange) {
  return { gte: new Date(Date.parse(`${r.from}T00:00:00Z`) - DAY), lte: new Date(Date.parse(`${r.to}T23:59:59Z`) + DAY) }
}

const isInvoice = (notes: string | null) => !!notes && (notes.startsWith('MEMBERSHIP:') || notes.startsWith('TRAINING:'))

export async function salesReport(r: ReportRange) {
  const inRange = (d: Date) => {
    const day = localDay(d, r.timeZone)
    return day >= r.from && day <= r.to ? day : null
  }
  const [orders, refunds] = await Promise.all([
    prisma.order.findMany({
      where: { paymentStatus: { in: SOLD }, createdAt: utcWindow(r) },
      select: {
        id: true, createdAt: true, total: true, subtotal: true, discount: true, shipping: true, tax: true, notes: true, userId: true, email: true,
        items: { select: { productId: true, name: true, quantity: true, total: true, product: { select: { name: true, category: { select: { id: true, name: true } } } } } },
      },
    }),
    prisma.refund.findMany({ where: { status: { not: 'FAILED' }, createdAt: utcWindow(r) }, select: { amount: true, createdAt: true } }),
  ])

  const days = new Map(daysBetween(r.from, r.to).map((d) => [d, { day: d, orders: 0, gross: 0, discounts: 0, shipping: 0, refunds: 0, memberships: 0, units: 0 }]))
  const products = new Map<string, { productId: string; name: string; category: string; units: number, revenue: number; orders: number }>()
  const categories = new Map<string, { category: string; units: number; revenue: number; orders: Set<string> }>()
  const customers = new Set<string>()

  for (const o of orders) {
    const day = inRange(o.createdAt)
    if (!day) continue
    const d = days.get(day)!
    d.orders += 1
    d.gross += o.total
    d.discounts += o.discount
    d.shipping += o.shipping
    customers.add(o.userId ?? o.email.toLowerCase())
    if (isInvoice(o.notes)) {
      d.memberships += o.total
      continue
    }
    for (const it of o.items) {
      d.units += it.quantity
      const name = it.product?.name ?? it.name
      const cat = it.product?.category?.name ?? 'Uncategorised'
      const p = products.get(it.productId) ?? { productId: it.productId, name, category: cat, units: 0, revenue: 0, orders: 0 }
      p.units += it.quantity
      p.revenue += it.total
      p.orders += 1
      products.set(it.productId, p)
      const c = categories.get(cat) ?? { category: cat, units: 0, revenue: 0, orders: new Set<string>() }
      c.units += it.quantity
      c.revenue += it.total
      c.orders.add(o.id)
      categories.set(cat, c)
    }
  }
  for (const rf of refunds) {
    const day = inRange(rf.createdAt)
    if (day) days.get(day)!.refunds += rf.amount
  }

  const byDay = [...days.values()].map((d) => ({ ...d, net: d.gross - d.refunds }))
  const totals = byDay.reduce(
    (t, d) => ({ orders: t.orders + d.orders, gross: t.gross + d.gross, discounts: t.discounts + d.discounts, shipping: t.shipping + d.shipping, refunds: t.refunds + d.refunds, memberships: t.memberships + d.memberships, units: t.units + d.units }),
    { orders: 0, gross: 0, discounts: 0, shipping: 0, refunds: 0, memberships: 0, units: 0 },
  )
  return {
    range: r,
    totals: { ...totals, net: totals.gross - totals.refunds, customers: customers.size, averageOrder: totals.orders ? Math.round(totals.gross / totals.orders) : 0 },
    byDay,
    byProduct: [...products.values()].sort((a, b) => b.revenue - a.revenue),
    byCategory: [...categories.values()].map((c) => ({ category: c.category, units: c.units, revenue: c.revenue, orders: c.orders.size })).sort((a, b) => b.revenue - a.revenue),
  }
}

export type SalesReport = Awaited<ReturnType<typeof salesReport>>
const usd = (c: number) => (c / 100).toFixed(2)

export function salesReportCsv(rep: SalesReport, view: 'day' | 'product' | 'category') {
  if (view === 'product') {
    return toCsv(rep.byProduct.map((p) => ({ product: p.name, category: p.category, units: p.units, order_lines: p.orders, revenue_usd: usd(p.revenue) })), ['product', 'category', 'units', 'order_lines', 'revenue_usd'])
  }
  if (view === 'category') {
    return toCsv(rep.byCategory.map((c) => ({ category: c.category, units: c.units, orders: c.orders, revenue_usd: usd(c.revenue) })), ['category', 'units', 'orders', 'revenue_usd'])
  }
  return toCsv(
    rep.byDay.map((d) => ({ day: d.day, orders: d.orders, units: d.units, gross_usd: usd(d.gross), discounts_usd: usd(d.discounts), shipping_usd: usd(d.shipping), memberships_usd: usd(d.memberships), refunds_usd: usd(d.refunds), net_usd: usd(d.net) })),
    ['day', 'orders', 'units', 'gross_usd', 'discounts_usd', 'shipping_usd', 'memberships_usd', 'refunds_usd', 'net_usd'],
  )
}
