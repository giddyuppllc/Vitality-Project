import { NextRequest, NextResponse } from 'next/server'
import { staffSession } from '@/lib/admin/session'
import { prisma } from '@/lib/prisma'
import { getSiteConfig } from '@/lib/site-settings'
import { logAudit } from '@/lib/audit'
import { parseIds } from '@/lib/admin/order-filters'
import { packingSlipsHtml } from '@/lib/admin/packing-slip'

export const dynamic = 'force-dynamic'

/** GET ?ids=a,b[&print=1] — printable packing slips, in the order given. */
export async function GET(req: NextRequest) {
  const admin = await staffSession('orders.slips')
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const ids = parseIds(sp.get('ids'), 200)
  const found = ids.length
    ? await prisma.order.findMany({
        where: { id: { in: ids } },
        include: {
          user: { select: { name: true } },
          shippingAddress: true,
          items: { select: { name: true, sku: true, quantity: true }, orderBy: { name: 'asc' } },
        },
      })
    : []
  const byId = new Map(found.map((o) => [o.id, o]))
  const orders = ids.map((id) => byId.get(id)).filter((o): o is NonNullable<typeof o> => !!o)
  const cfg = await getSiteConfig()
  if (orders.length) {
    await logAudit({
      userId: admin.id,
      userEmail: admin.email,
      action: 'order.packing_slip',
      entityType: 'Order',
      entityId: orders.length === 1 ? orders[0].id : null,
      metadata: { orders: orders.map((o) => o.orderNumber) },
    })
  }
  const html = packingSlipsHtml(
    orders.map((o) => ({
      orderNumber: o.orderNumber,
      createdAt: o.createdAt,
      email: o.email,
      customerName: o.user?.name ?? o.shippingAddress?.name ?? null,
      shippingAddress: o.shippingAddress,
      items: o.items,
      trackingNumber: o.trackingNumber,
    })),
    { name: cfg.siteName, contactEmail: cfg.contactEmail },
    { autoPrint: sp.get('print') === '1' },
  )
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  })
}
