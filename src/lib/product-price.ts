import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/**
 * ONE price per sellable unit.
 *
 * Checkout charges the SIZE (ProductVariant.price) whenever a product is sold
 * in sizes (lib/pricing: `variant?.price ?? p.price`, and a sized product
 * can't be bought without a size). Product.price was a second, hand-edited
 * number on those products: the edit page offered it as "Price", Kevin
 * changed it, the save "worked", and the store went on charging the size
 * price — and anything that read Product.price (search, emails, exports)
 * showed a price nobody was charged. So:
 *
 *   - products WITH sizes: Product.price is DERIVED = the cheapest sellable
 *     size (price > 0), rewritten by syncProductPrice() after every size
 *     write. The admin API refuses to set it directly.
 *   - products WITHOUT sizes: Product.price is the real price, edited as before.
 *
 * Every change to a price is logged as an AuditLog `price.change` row (who,
 * when, old, new, source) — the per-product price history with revert
 * (/admin/products/[id]/edit → Price history).
 */

export type Db = Omit<typeof prisma, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>

export const PRICE_FIELDS = ['price', 'memberPrice', 'comparePrice', 'salePrice', 'supplierCost', 'marketMedian', 'wholesalePrice'] as const
export type PriceField = (typeof PRICE_FIELDS)[number]

export interface PriceChange {
  productId: string
  variantId: string | null
  field: PriceField | string
  from: number | string | null
  to: number | string | null
  /** Overrides the batch's source for this row (e.g. 'derived from sizes'). */
  source?: string
}

export interface Actor {
  userId?: string | null
  userEmail?: string | null
}

/** Log price changes as AuditLog `price.change` rows (one per change). */
export async function recordPriceChanges(db: Db, changes: PriceChange[], actor: Actor, source: string): Promise<void> {
  const rows = changes.filter((c) => c.from !== c.to)
  if (!rows.length) return
  await db.auditLog.createMany({
    data: rows.map((c) => ({
      userId: actor.userId ?? undefined,
      userEmail: actor.userEmail ?? undefined,
      action: 'price.change',
      entityType: 'Product',
      entityId: c.productId,
      metadata: JSON.stringify({ variantId: c.variantId, field: c.field, from: c.from, to: c.to, source: c.source ?? source }),
    })),
  })
}

/** THE rule: a sized product's price is its cheapest sellable size (null: leave it). */
export function derivedProductPrice(sizePrices: number[]): number | null {
  const sellable = sizePrices.filter((x) => x > 0)
  return sellable.length ? Math.min(...sellable) : null
}

/**
 * For batched admin saves (one Prisma `$transaction([...])`): the derived
 * Product.price write as an unexecuted Prisma op, plus its history row — or
 * null when the price does not move. `sizePrices` = every size's price AFTER
 * the save. Same rule as syncProductPrice.
 */
export function productPriceSyncOp(productId: string, currentPrice: number, sizePrices: number[]) {
  const to = derivedProductPrice(sizePrices)
  if (to == null || to === currentPrice) return null
  const change: PriceChange = { productId, variantId: null, field: 'price', from: currentPrice, to, source: 'derived from sizes' }
  return { change, op: prisma.product.update({ where: { id: productId }, data: { price: to }, select: { id: true } }) }
}

/** Write already-derived Product.price values for many products in ONE statement (pricing sheet). */
export async function writeDerivedPrices(db: Db, changes: PriceChange[]): Promise<void> {
  if (!changes.length) return
  const values = Prisma.join(changes.map((c) => Prisma.sql`(${c.productId}::text, ${c.to as number}::int)`))
  await db.$executeRaw`UPDATE products AS p SET price = d.price, "updatedAt" = now() FROM (VALUES ${values}) AS d(id, price) WHERE p.id = d.id`
}

/**
 * Derive Product.price from its sizes (cheapest sellable). No-op for a
 * product without sizes, or one whose sizes are all unpriced (it can't be
 * sold either way; the old number is left for the record). Returns the change.
 */
export async function syncProductPrice(productId: string, db: Db = prisma, actor: Actor = {}): Promise<PriceChange | null> {
  const p = await db.product.findUnique({ where: { id: productId }, select: { price: true, variants: { select: { price: true } } } })
  if (!p) return null
  const cheapest = derivedProductPrice(p.variants.map((v) => v.price))
  if (cheapest == null || cheapest === p.price) return null
  await db.product.update({ where: { id: productId }, data: { price: cheapest } })
  const change: PriceChange = { productId, variantId: null, field: 'price', from: p.price, to: cheapest }
  await recordPriceChanges(db, [change], actor, 'derived from sizes')
  return change
}

/**
 * Optimistic concurrency for admin edits. The form sends, for each field it
 * changed, the value it showed when it was opened (`expected`). If the row
 * holds something else now, someone (another tab, the pricing sheet, a
 * checkout decrementing stock) saved in between — refuse instead of
 * overwriting their newer value with the stale form.
 */
export function staleFields(current: Record<string, unknown>, expected: Record<string, unknown> | undefined): string[] {
  if (!expected) return []
  const norm = (v: unknown) => (v === undefined ? null : Array.isArray(v) ? JSON.stringify(v) : v)
  return Object.keys(expected).filter((k) => k in current && norm(current[k]) !== norm(expected[k]))
}

const FIELD_WORDS: Record<string, string> = {
  name: 'name', shortDesc: 'short description', description: 'description', comparePrice: 'compare-at price', salePrice: 'sale price',
  price: 'price', inventory: 'stock', sku: 'SKU', categoryId: 'category', tags: 'tags', status: 'status', featured: 'featured',
}
export const staleMessage = (fields: string[]) =>
  `Someone saved this since you opened it (${fields.map((f) => FIELD_WORDS[f] ?? f).join(', ')}). Reload to see the current values, then make your edit again.`

export type UnitResolution<V> =
  | { ok: true; variant: V | null; price: number; fallback: boolean }
  | { ok: false; reason: 'variant-not-found' | 'variant-required' }

/**
 * Which size a cart/order line buys, and its price — the ONE rule shared by
 * the cart engine (lib/pricing) and both checkouts.
 *
 *   variantId given      → that size (must belong to the product).
 *   no variantId, 1 size → that size. Carts saved before every product got a
 *                          size (009b migration) carry no variantId.
 *   no variantId, 2+     → refused: the shopper must choose.
 *   product with NO size → Product.price, as a defensive fallback only. Every
 *                          sellable product has a size since 009b; hitting
 *                          this logs loudly (a test asserts it never happens
 *                          for active products).
 */
export function resolveUnit<V extends { id: string; price: number }>(
  product: { id: string; name: string; price: number; variants: V[] },
  variantId: string | null | undefined,
): UnitResolution<V> {
  if (variantId) {
    const v = product.variants.find((x) => x.id === variantId)
    return v ? { ok: true, variant: v, price: v.price, fallback: false } : { ok: false, reason: 'variant-not-found' }
  }
  if (product.variants.length === 1) return { ok: true, variant: product.variants[0], price: product.variants[0].price, fallback: false }
  if (product.variants.length > 1) return { ok: false, reason: 'variant-required' }
  console.error(`[pricing] FALLBACK: "${product.name}" (${product.id}) has no sizes — charged Product.price. Every sellable product must have a size; run prisma/migrations-manual/009b_single_price_data.sql or add a size in admin.`)
  return { ok: true, variant: null, price: product.price, fallback: true }
}

/** "Retatrutide — 10 mg", or just the name for a product's single "Standard" size. */
export function lineName(productName: string, variant: { name: string } | null): string {
  return variant && variant.name !== DEFAULT_SIZE_NAME ? `${productName} — ${variant.name}` : productName
}

export const DEFAULT_SIZE_NAME = 'Standard'

/**
 * Give a product with no sizes its single "Standard" size (price, member
 * price, SKU and stock carried over; admin-only economics re-keyed to it) —
 * the same step 009b_single_price_data.sql runs for every product. Returns
 * the size's id (the existing one when it already has sizes, any of them).
 */
export async function ensureDefaultVariant(productId: string, db: Db): Promise<string> {
  const p = await db.product.findUnique({
    where: { id: productId },
    select: { price: true, memberPrice: true, sku: true, inventory: true, variants: { select: { id: true }, take: 1 } },
  })
  if (!p) throw new Error('Product not found')
  if (p.variants.length) return p.variants[0].id
  const v = await db.productVariant.create({
    data: { productId, name: DEFAULT_SIZE_NAME, sku: p.sku, price: p.price, memberPrice: p.memberPrice, inventory: p.inventory },
    select: { id: true },
  })
  await db.productEconomics.updateMany({ where: { productId, variantKey: '' }, data: { variantKey: v.id, variantId: v.id } })
  return v.id
}
