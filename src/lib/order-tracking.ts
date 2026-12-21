import { prisma } from '@/lib/prisma'

/**
 * Public order lookup (/track). A shopper — guest or not — enters the order
 * number and the email used at checkout. Both must match; any mismatch gets
 * the same "not found" so the form can't be used to probe order numbers or
 * emails. Returns only what the buyer already knows plus shipping progress:
 * no street address, no prices beyond the total, nothing internal.
 */
export type TrackedOrder = {
  orderNumber: string
  placedAt: string
  status: string
  paymentStatus: string
  total: number
  awaitingPayment: boolean
  items: Array<{ name: string; quantity: number }>
  shipTo: string | null
  trackingNumber: string | null
  trackingUrl: string | null
  shipments: Array<{ status: string; carrier: string | null; trackingNumber: string | null; trackingUrl: string | null; shippedAt: string | null; deliveredAt: string | null }>
  steps: Array<{ key: 'placed' | 'paid' | 'shipped' | 'delivered'; label: string; done: boolean }>
}

export function normalizeOrderNumber(raw: unknown): string {
  return String(raw ?? '').trim().replace(/^#/, '').slice(0, 64)
}

/** http(s) links only — a tracking URL is admin-typed text. */
function safeUrl(u: string | null): string | null {
  if (!u) return null
  try {
    const p = new URL(u)
    return p.protocol === 'https:' || p.protocol === 'http:' ? p.toString() : null
  } catch {
    return null
  }
}

export async function lookupOrder(orderNumberRaw: unknown, emailRaw: unknown): Promise<TrackedOrder | null> {
  const orderNumber = normalizeOrderNumber(orderNumberRaw)
  const email = String(emailRaw ?? '').trim().toLowerCase()
  if (!orderNumber || !email || email.length > 254) return null
  const o = await prisma.order.findFirst({
    where: { orderNumber: { equals: orderNumber, mode: 'insensitive' } },
    include: {
      items: { select: { name: true, quantity: true } },
      shippingAddress: { select: { city: true, state: true } },
      fulfillments: {
        select: { status: true, carrier: true, trackingNumber: true, trackingUrl: true, shippedAt: true, deliveredAt: true },
        orderBy: { createdAt: 'asc' },
      },
    },
  })
  if (!o || o.email.trim().toLowerCase() !== email) return null

  const paid = o.paymentStatus === 'PAID' || o.paymentStatus === 'PARTIALLY_REFUNDED'
  const shipped = o.status === 'SHIPPED' || o.status === 'DELIVERED' || o.fulfillments.some((f) => f.shippedAt || f.status === 'SHIPPED' || f.status === 'DELIVERED')
  const delivered = o.status === 'DELIVERED'
  return {
    orderNumber: o.orderNumber,
    placedAt: o.createdAt.toISOString(),
    status: o.status,
    paymentStatus: o.paymentStatus,
    total: o.total,
    awaitingPayment: o.paymentStatus === 'UNPAID' && o.status === 'PENDING',
    items: o.items,
    shipTo: o.shippingAddress ? `${o.shippingAddress.city}, ${o.shippingAddress.state}` : null,
    trackingNumber: o.trackingNumber,
    trackingUrl: safeUrl(o.trackingUrl),
    shipments: o.fulfillments.map((f) => ({
      status: f.status,
      carrier: f.carrier,
      trackingNumber: f.trackingNumber,
      trackingUrl: safeUrl(f.trackingUrl),
      shippedAt: f.shippedAt?.toISOString() ?? null,
      deliveredAt: f.deliveredAt?.toISOString() ?? null,
    })),
    steps: [
      { key: 'placed', label: 'Order placed', done: true },
      { key: 'paid', label: 'Payment confirmed', done: paid },
      { key: 'shipped', label: 'Shipped', done: shipped },
      { key: 'delivered', label: 'Delivered', done: delivered },
    ],
  }
}
