import { prisma } from '@/lib/prisma'
import { lineName, resolveUnit } from '@/lib/product-price'
import { productImage } from '@/lib/product-image'

/**
 * "Buy again" for a past order (account order page). Returns cart REFS only —
 * never prices; the cart re-prices everything at today's prices via /api/cart.
 * Lines whose product is no longer on sale (not ACTIVE, size removed, or
 * unpriced) are listed as skipped so the shopper is told, not surprised.
 */
export type ReorderLine = { productId: string; variantId?: string; name: string; slug: string; image: string; quantity: number }

export async function reorderLines(items: Array<{ productId: string; variantId: string | null; name: string; quantity: number }>) {
  const ids = [...new Set(items.map((i) => i.productId))]
  const products = ids.length
    ? await prisma.product.findMany({
        where: { id: { in: ids } },
        select: {
          id: true, name: true, slug: true, price: true, status: true,
          images: { select: { url: true }, take: 1, orderBy: { position: 'asc' } },
          variants: { select: { id: true, name: true, price: true } },
        },
      })
    : []
  const byId = new Map(products.map((p) => [p.id, p]))
  const lines: ReorderLine[] = []
  const skipped: string[] = []
  for (const it of items) {
    const p = byId.get(it.productId)
    if (!p || p.status !== 'ACTIVE') {
      skipped.push(it.name)
      continue
    }
    const unit = resolveUnit(p, it.variantId)
    if (!unit.ok || unit.price <= 0) {
      skipped.push(it.name)
      continue
    }
    const existing = lines.find((l) => l.productId === p.id && (l.variantId ?? null) === (unit.variant?.id ?? null))
    if (existing) {
      existing.quantity = Math.min(99, existing.quantity + it.quantity)
      continue
    }
    lines.push({
      productId: p.id,
      variantId: unit.variant?.id,
      name: lineName(p.name, unit.variant),
      slug: p.slug,
      image: productImage(p),
      quantity: Math.max(1, Math.min(99, it.quantity)),
    })
  }
  return { lines, skipped }
}
