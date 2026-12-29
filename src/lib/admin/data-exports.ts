import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { parseDateOnly } from '@/lib/admin/date-range'
import { getTierLabels } from '@/lib/tier-benefits'

/**
 * Owner data exports (admin: /admin/exports, /api/admin/exports). Admin only.
 *
 * RETAIL DATA ONLY: nothing here reads Product.cost or ProductEconomics
 * (supplier cost, wholesale, market) — those stay in the pricing sheet.
 * Dates are YYYY-MM-DD (UTC days, "to" inclusive), the same as the order
 * list and the sales reports.
 */

export const EXPORT_KINDS = ['customers', 'members', 'products', 'discount-usage'] as const
export type ExportKind = (typeof EXPORT_KINDS)[number]

export interface ExportRange {
  from: string
  to: string
}

function createdRange(r: ExportRange): Prisma.DateTimeFilter | undefined {
  const from = parseDateOnly(r.from)
  const to = parseDateOnly(r.to, { endOfDay: true })
  if (!from && !to) return undefined
  return { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : '')
const dollars = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2))

/** Customers who signed up in the range, with paid-order totals. */
export async function customerRows(r: ExportRange) {
  const createdAt = createdRange(r)
  const users = await prisma.user.findMany({
    where: { role: 'CUSTOMER', ...(createdAt ? { createdAt } : {}) },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      membership: { select: { tier: true, status: true } },
      orders: { where: { paymentStatus: 'PAID' }, select: { total: true, createdAt: true } },
    },
  })
  const labels = await getTierLabels()
  return users.map((u) => ({
    customer_id: u.id,
    name: u.name ?? '',
    email: u.email,
    signed_up: iso(u.createdAt),
    membership: u.membership && u.membership.tier !== 'NONE' ? labels[u.membership.tier] : '',
    membership_status: u.membership && u.membership.tier !== 'NONE' ? u.membership.status : '',
    paid_orders: u.orders.length,
    lifetime_paid: dollars(u.orders.reduce((s, o) => s + o.total, 0)),
    last_paid_order: iso(u.orders.reduce<Date | null>((m, o) => (!m || o.createdAt > m ? o.createdAt : m), null)),
  }))
}

/** Memberships started in the range (any status). */
export async function memberRows(r: ExportRange) {
  const startedAt = createdRange(r)
  const rows = await prisma.membership.findMany({
    where: { tier: { not: 'NONE' }, ...(startedAt ? { startedAt } : {}) },
    orderBy: { startedAt: 'desc' },
    select: {
      tier: true,
      status: true,
      monthlyPriceCents: true,
      nextMonthlyPriceCents: true,
      startedAt: true,
      paymentConfirmedAt: true,
      renewsAt: true,
      cancelledAt: true,
      freePeptideCreditsThisPeriod: true,
      freePeptidesUsedThisPeriod: true,
      user: { select: { id: true, name: true, email: true } },
    },
  })
  const labels = await getTierLabels()
  return rows.map((m) => ({
    customer_id: m.user.id,
    name: m.user.name ?? '',
    email: m.user.email,
    tier: labels[m.tier],
    status: m.status,
    monthly_price: dollars(m.monthlyPriceCents),
    next_monthly_price: dollars(m.nextMonthlyPriceCents),
    started: iso(m.startedAt),
    first_paid: iso(m.paymentConfirmedAt),
    renews: iso(m.renewsAt),
    cancelled: iso(m.cancelledAt),
    free_peptides_this_period: m.freePeptideCreditsThisPeriod,
    free_peptides_used: m.freePeptidesUsedThisPeriod,
  }))
}

/** Every size of every product with its RETAIL prices and stock. No cost data. */
export async function productRows() {
  const products = await prisma.product.findMany({
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      category: { select: { name: true } },
      variants: { orderBy: { price: 'asc' }, select: { id: true, name: true, sku: true, price: true, memberPrice: true, inventory: true } },
    },
  })
  return products.flatMap((p) =>
    p.variants.map((v) => ({
      product_id: p.id,
      product: p.name,
      slug: p.slug,
      category: p.category?.name ?? '',
      status: p.status,
      size_id: v.id,
      size: v.name,
      sku: v.sku ?? '',
      price: dollars(v.price),
      member_price: dollars(v.memberPrice),
      stock: v.inventory,
    })),
  )
}

/** Orders placed in the range with a discount code. */
export async function discountUsageRows(r: ExportRange) {
  const createdAt = createdRange(r)
  const orders = await prisma.order.findMany({
    where: { discountCode: { not: null }, ...(createdAt ? { createdAt } : {}) },
    orderBy: { createdAt: 'desc' },
    select: { orderNumber: true, createdAt: true, discountCode: true, email: true, status: true, paymentStatus: true, subtotal: true, discount: true, total: true },
  })
  return orders.map((o) => ({
    date: iso(o.createdAt),
    order: o.orderNumber,
    code: o.discountCode ?? '',
    email: o.email,
    status: o.status,
    payment: o.paymentStatus,
    subtotal: dollars(o.subtotal),
    total_discount: dollars(o.discount),
    total: dollars(o.total),
  }))
}

/** Per-code summary for the discounts page: orders and paid revenue in the range. */
export async function discountUsageSummary(r: ExportRange) {
  const createdAt = createdRange(r)
  const grouped = await prisma.order.groupBy({
    by: ['discountCode'],
    where: { discountCode: { not: null }, status: { not: 'CANCELLED' }, ...(createdAt ? { createdAt } : {}) },
    _count: { _all: true },
    _sum: { total: true, discount: true },
  })
  return new Map(grouped.map((g) => [g.discountCode ?? '', { orders: g._count._all, revenue: g._sum.total ?? 0, discount: g._sum.discount ?? 0 }]))
}

export async function exportRows(kind: ExportKind, r: ExportRange): Promise<Array<Record<string, unknown>>> {
  switch (kind) {
    case 'customers':
      return customerRows(r)
    case 'members':
      return memberRows(r)
    case 'products':
      return productRows()
    case 'discount-usage':
      return discountUsageRows(r)
  }
}

export const EXPORT_HEADERS: Record<ExportKind, string[]> = {
  customers: ['customer_id', 'name', 'email', 'signed_up', 'membership', 'membership_status', 'paid_orders', 'lifetime_paid', 'last_paid_order'],
  members: ['customer_id', 'name', 'email', 'tier', 'status', 'monthly_price', 'next_monthly_price', 'started', 'first_paid', 'renews', 'cancelled', 'free_peptides_this_period', 'free_peptides_used'],
  products: ['product_id', 'product', 'slug', 'category', 'status', 'size_id', 'size', 'sku', 'price', 'member_price', 'stock'],
  'discount-usage': ['date', 'order', 'code', 'email', 'status', 'payment', 'subtotal', 'total_discount', 'total'],
}
