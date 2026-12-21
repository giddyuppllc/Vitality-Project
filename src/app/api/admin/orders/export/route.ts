import { NextRequest, NextResponse } from 'next/server'
import { staffSession } from '@/lib/admin/session'
import { prisma } from '@/lib/prisma'
import { toCsv, csvResponse } from '@/lib/csv'
import { orderOrderBy, orderWhere, parseIds, parseOrderFilters } from '@/lib/admin/order-filters'

export const dynamic = 'force-dynamic'

const ORDER_CSV_HEADERS = [
  'order_number', 'status', 'payment_status', 'email', 'customer_name',
  'subtotal_cents', 'discount_cents', 'shipping_cents', 'tax_cents', 'total_cents',
  'discount_code', 'channel', 'items', 'tracking', 'created_at',
  // Added later — kept at the end so existing spreadsheets keep their columns.
  'payment_method', 'line_items', 'units', 'ship_name', 'ship_city', 'ship_state', 'ship_zip', 'ship_country', 'tracking_url',
] as const

/**
 * GET — orders CSV. Takes the same filters as /admin/orders (q, status,
 * payment, channel, from, to) so the export matches the list, or ?ids=a,b
 * for the rows selected there. No parameters = every order (as before).
 */
export async function GET(req: NextRequest) {
  if (!(await staffSession('orders.export'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const sp = req.nextUrl.searchParams
  const ids = parseIds(sp.get('ids'), 1000)
  const filters = parseOrderFilters(sp)
  const where = ids.length ? { id: { in: ids } } : orderWhere(filters)

  const orders = await prisma.order.findMany({
    where,
    include: {
      user: { select: { name: true, email: true } },
      items: { select: { name: true, quantity: true } },
      shippingAddress: { select: { name: true, city: true, state: true, zip: true, country: true } },
    },
    // Same column sort as the list (?sort=&dir=), newest first by default.
    orderBy: orderOrderBy(filters),
  })

  const rows = orders.map((o) => ({
    order_number: o.orderNumber,
    status: o.status,
    payment_status: o.paymentStatus,
    email: o.email,
    customer_name: o.user?.name ?? '',
    subtotal_cents: o.subtotal,
    discount_cents: o.discount,
    shipping_cents: o.shipping,
    tax_cents: o.tax,
    total_cents: o.total,
    discount_code: o.discountCode ?? '',
    channel: o.salesChannel,
    items: o.items.length,
    tracking: o.trackingNumber ?? '',
    created_at: o.createdAt.toISOString(),
    payment_method: o.paymentMethod ?? '',
    line_items: o.items.map((i) => `${i.quantity} x ${i.name}`).join('; '),
    units: o.items.reduce((n, i) => n + i.quantity, 0),
    ship_name: o.shippingAddress?.name ?? '',
    ship_city: o.shippingAddress?.city ?? '',
    ship_state: o.shippingAddress?.state ?? '',
    ship_zip: o.shippingAddress?.zip ?? '',
    ship_country: o.shippingAddress?.country ?? '',
    tracking_url: o.trackingUrl ?? '',
  }))

  return csvResponse(toCsv(rows, [...ORDER_CSV_HEADERS]), `orders-${new Date().toISOString().slice(0, 10)}.csv`)
}
