import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'
import { localDay } from '@/lib/vip/engagement'
import { SOLD } from '@/lib/admin/sales-report'

/**
 * Repeat-purchase / cohort report for /admin/reports.
 *
 * A customer = order.userId, else the lower-cased order email (guest orders).
 * Only sales count: payment PAID or PARTIALLY_REFUNDED (the same SOLD rule as
 * the sales report). Membership and training invoices are left out — a
 * monthly membership renewal is not a repeat product purchase.
 *
 * Cohort = the store-time-zone month of a customer's FIRST sale (over all
 * history). Each cohort row then shows, for month 0, 1, 2…, how many of its
 * customers bought in that month and what they spent.
 */

const DAY = 86_400_000
const isInvoice = (notes: string | null) => !!notes && (notes.startsWith('MEMBERSHIP:') || notes.startsWith('TRAINING:'))

export const monthOf = (d: Date, tz: string) => localDay(d, tz).slice(0, 7)

/** Whole months from a to b ('YYYY-MM'). */
export function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split('-').map(Number)
  const [by, bm] = b.split('-').map(Number)
  return (by - ay) * 12 + (bm - am)
}

export function addMonths(m: string, n: number): string {
  const [y, mo] = m.split('-').map(Number)
  const t = y * 12 + (mo - 1) + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

export type CohortRow = {
  month: string
  customers: number
  revenue: number
  /** index = months since first order; [0] is the first month itself. */
  cells: Array<{ customers: number; revenue: number }>
}

export type SaleLite = { createdAt: Date; total: number; userId: string | null; email: string; notes: string | null }

/** Pure core, so it is testable without a database. */
export function buildCohorts(sales: SaleLite[], opts: { timeZone: string; months: number; now?: Date }) {
  const tz = opts.timeZone
  const months = Math.min(24, Math.max(1, Math.floor(opts.months)))
  const nowMonth = monthOf(opts.now ?? new Date(), tz)
  const firstMonth = addMonths(nowMonth, -(months - 1))

  const byCustomer = new Map<string, Array<{ at: Date; total: number }>>()
  for (const s of sales) {
    if (isInvoice(s.notes)) continue
    const key = s.userId ?? `email:${s.email.trim().toLowerCase()}`
    const list = byCustomer.get(key) ?? []
    list.push({ at: s.createdAt, total: s.total })
    byCustomer.set(key, list)
  }

  const cohorts = new Map<string, CohortRow>()
  for (let i = 0; i < months; i++) {
    const m = addMonths(firstMonth, i)
    cohorts.set(m, { month: m, customers: 0, revenue: 0, cells: Array.from({ length: monthsBetween(m, nowMonth) + 1 }, () => ({ customers: 0, revenue: 0 })) })
  }

  let customers = 0
  let repeaters = 0
  const gaps: number[] = []
  for (const list of byCustomer.values()) {
    list.sort((a, b) => a.at.getTime() - b.at.getTime())
    const start = monthOf(list[0].at, tz)
    const row = cohorts.get(start)
    if (!row) continue // first order outside the window
    customers += 1
    row.customers += 1
    if (list.length > 1) {
      repeaters += 1
      gaps.push((list[1].at.getTime() - list[0].at.getTime()) / DAY)
    }
    const seen = new Set<number>()
    for (const o of list) {
      const k = monthsBetween(start, monthOf(o.at, tz))
      const cell = row.cells[k]
      if (!cell) continue
      cell.revenue += o.total
      row.revenue += o.total
      if (!seen.has(k)) {
        seen.add(k)
        cell.customers += 1
      }
    }
  }

  gaps.sort((a, b) => a - b)
  const median = gaps.length ? (gaps.length % 2 ? gaps[(gaps.length - 1) / 2] : (gaps[gaps.length / 2 - 1] + gaps[gaps.length / 2]) / 2) : null
  const buckets = [
    { label: 'Within 30 days', max: 30 },
    { label: '31–60 days', max: 60 },
    { label: '61–90 days', max: 90 },
    { label: '91–180 days', max: 180 },
    { label: 'Over 180 days', max: Infinity },
  ].map((b, i, all) => ({
    label: b.label,
    customers: gaps.filter((g) => g <= b.max && (i === 0 || g > all[i - 1].max)).length,
  }))

  return {
    window: { from: firstMonth, to: nowMonth, months, timeZone: tz },
    cohorts: [...cohorts.values()],
    customers,
    repeatCustomers: repeaters,
    repeatRate: customers ? repeaters / customers : 0,
    secondOrder: {
      medianDays: median === null ? null : Math.round(median * 10) / 10,
      averageDays: gaps.length ? Math.round((gaps.reduce((s, g) => s + g, 0) / gaps.length) * 10) / 10 : null,
      buckets,
    },
  }
}

export type CohortReport = ReturnType<typeof buildCohorts>

export async function cohortReport(opts: { timeZone: string; months: number; now?: Date }): Promise<CohortReport> {
  const sales = await prisma.order.findMany({
    where: { paymentStatus: { in: SOLD } },
    select: { createdAt: true, total: true, userId: true, email: true, notes: true },
  })
  return buildCohorts(sales, opts)
}

export function cohortCsv(rep: CohortReport): string {
  const rows: Array<Record<string, string | number>> = []
  for (const c of rep.cohorts) {
    c.cells.forEach((cell, k) => {
      rows.push({
        cohort_month: c.month,
        cohort_customers: c.customers,
        months_since_first_order: k,
        month: addMonths(c.month, k),
        active_customers: cell.customers,
        retention_pct: c.customers ? ((cell.customers / c.customers) * 100).toFixed(1) : '0.0',
        revenue_usd: (cell.revenue / 100).toFixed(2),
      })
    })
  }
  return toCsv(rows, ['cohort_month', 'cohort_customers', 'months_since_first_order', 'month', 'active_customers', 'retention_pct', 'revenue_usd'])
}
