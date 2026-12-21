import { prisma } from '@/lib/prisma'
import { decrementStock } from '@/lib/inventory'
import { lowStockLevel } from '@/lib/stock-ledger'
import { notifyAdmin } from '@/lib/notify'
import { getSiteConfig } from '@/lib/site-settings'

/**
 * Take stock for every line of an order that has just been paid, and raise a
 * low-stock bell alert for any size that falls to its alert level.
 *
 * Both confirm paths (lib/order-payment.ts markOrderPaid and the order-detail
 * PATCH) ran an identical copy of this loop; it lives here once now. The
 * alert level is the product's own override when set, else the store-wide
 * level (Settings -> Storefront). Never throws.
 */
export async function takeStockForPaidOrder(
  order: { id: string; items: { productId: string; variantId: string | null; quantity: number }[] },
  context: string,
): Promise<void> {
  const storeLevel = (await getSiteConfig()).lowStockThreshold
  for (const item of order.items) {
    try {
      const res = await decrementStock(
        { variantId: item.variantId, productId: item.productId, quantity: item.quantity },
        context,
        { orderId: order.id },
      )
      if (item.variantId) {
        const v = await prisma.productVariant.findUnique({
          where: { id: item.variantId },
          include: { product: { select: { name: true, lowStockThreshold: true } } },
        })
        if (v && res.remaining <= lowStockLevel(v.product, storeLevel)) {
          await notifyAdmin({
            key: 'admin.low_stock',
            dedupeKey: `variant:${v.id}:order:${order.id}`,
            inapp: {
              type: 'LOW_STOCK',
              title: `Low stock: ${v.product.name} (${v.name})`,
              body: `Variant inventory is at ${res.remaining}.`,
              link: `/admin/products/${v.productId}/edit`,
              entityType: 'ProductVariant',
              entityId: v.id,
            },
          })
        }
      } else {
        const p = await prisma.product.findUnique({ where: { id: item.productId } })
        if (p && res.remaining <= lowStockLevel(p, storeLevel)) {
          await notifyAdmin({
            key: 'admin.low_stock',
            dedupeKey: `product:${p.id}:order:${order.id}`,
            inapp: {
              type: 'LOW_STOCK',
              title: `Low stock: ${p.name}`,
              body: `Product inventory is at ${res.remaining}.`,
              link: `/admin/products/${p.id}/edit`,
              entityType: 'Product',
              entityId: p.id,
            },
          })
        }
      }
    } catch (err) {
      console.error(`[${context}] inventory decrement failed:`, err)
    }
  }
}
