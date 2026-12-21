import { prisma } from '@/lib/prisma'
import { cached } from '@/lib/data-cache'
import { getRelatedTiles, getTilesByIds, type TileProduct } from '@/lib/catalog'
import { sellableVariants } from '@/lib/display-price'

/**
 * "Frequently bought together" on a product page, from REAL paid orders.
 *
 * For product P: every other product that appeared in the same paid order as
 * P, counted once per order (two sizes of one product in an order count
 * once). Only paid, non-cancelled, non-refunded orders count, and only lines
 * that were sold (price above $0, so member freebies never pair). A product
 * needs to have been bought with P in at least MIN_SHARED_ORDERS orders.
 *
 * Computed on request and cached (lib/data-cache) for BOUGHT_TOGETHER_TTL_MS:
 * the counts are an aggregate over all orders, the same for every visitor —
 * no customer, order or amount ever leaves this module, only product ids.
 * The ids are then turned into tiles from the live catalogue, so a product
 * taken off sale drops out immediately.
 *
 * When there is not enough order data yet, the caller gets the existing
 * related products instead, flagged `source: 'related'`, so the page never
 * calls them "bought together".
 */
export const MIN_SHARED_ORDERS = 2
export const BOUGHT_TOGETHER_TTL_MS = 60 * 60_000
export const BOUGHT_TOGETHER_TAG = 'bought-together'

export async function coPurchasedProductIds(productId: string, limit = 8): Promise<Array<{ productId: string; orders: number }>> {
  const rows = await prisma.$queryRaw<Array<{ productId: string; orders: number }>>`
    SELECT other."productId" AS "productId", COUNT(DISTINCT other."orderId")::int AS "orders"
    FROM order_items mine
    JOIN orders o ON o.id = mine."orderId"
    JOIN order_items other ON other."orderId" = mine."orderId" AND other."productId" <> mine."productId"
    WHERE mine."productId" = ${productId}
      AND mine.price > 0
      AND other.price > 0
      AND o."paymentStatus" = 'PAID'
      AND o.status NOT IN ('CANCELLED', 'REFUNDED')
    GROUP BY other."productId"
    HAVING COUNT(DISTINCT other."orderId") >= ${MIN_SHARED_ORDERS}
    ORDER BY "orders" DESC, other."productId" ASC
    LIMIT ${limit}
  `
  return rows.map((r) => ({ productId: r.productId, orders: Number(r.orders) }))
}

export interface BoughtTogether {
  source: 'orders' | 'related'
  products: TileProduct[]
}

const buyable = (p: TileProduct) => (p.variants.length > 0 ? sellableVariants(p.variants).length > 0 : p.price > 0)

export async function getBoughtTogether(productId: string, limit = 3): Promise<BoughtTogether> {
  const co = await cached(`bought-together:${productId}`, [BOUGHT_TOGETHER_TAG], BOUGHT_TOGETHER_TTL_MS, () =>
    coPurchasedProductIds(productId),
  )
  const fromOrders = (await getTilesByIds(co.map((c) => c.productId))).filter(buyable).slice(0, limit)
  if (fromOrders.length > 0) return { source: 'orders', products: fromOrders }
  const related = (await getRelatedTiles(productId, limit + 3)).filter(buyable).slice(0, Math.min(limit, 2))
  return { source: 'related', products: related }
}
