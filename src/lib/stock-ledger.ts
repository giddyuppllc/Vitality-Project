import type { Prisma, StockMovementReason } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { parseDateOnly } from '@/lib/admin/date-range'

/**
 * The stock ledger: one StockMovement row for every change to a stock level.
 *
 * A level lives on a size (ProductVariant.inventory) or, for a product sold
 * without sizes, on the product (Product.inventory). Every writer of either
 * number records a movement here:
 *
 *   SALE            lib/inventory.ts decrementStock (mark-paid, order PATCH, checkout)
 *   RESTOCK …       adjustStock below (admin "Adjust stock")
 *   ADJUSTMENT      size create / edit / delete, product stock edit (admin APIs)
 *
 * Each row carries the delta AND the level straight after it, so the history
 * reads like a bank statement and a gap in it is visible.
 */

export const STOCK_REASONS = ['SALE', 'RESTOCK', 'ADJUSTMENT', 'RETURN', 'CANCEL_RESTORE', 'CORRECTION'] as const satisfies readonly StockMovementReason[]

/** Reasons an admin may pick for a manual adjustment (SALE comes from orders only). */
export const MANUAL_STOCK_REASONS = ['RESTOCK', 'ADJUSTMENT', 'RETURN', 'CANCEL_RESTORE', 'CORRECTION'] as const satisfies readonly StockMovementReason[]
export type ManualStockReason = (typeof MANUAL_STOCK_REASONS)[number]

export const STOCK_REASON_LABELS: Record<StockMovementReason, string> = {
  SALE: 'Sale',
  RESTOCK: 'Restock',
  ADJUSTMENT: 'Adjustment',
  RETURN: 'Return',
  CANCEL_RESTORE: 'Cancelled order restored',
  CORRECTION: 'Count correction',
}

export interface StockActor {
  id?: string | null
  email?: string | null
}

type Db = Pick<typeof prisma, 'product' | 'productVariant' | 'stockMovement'>

export interface MovementInput {
  productId: string
  variantId?: string | null
  delta: number
  resultingLevel: number
  reason: StockMovementReason
  note?: string | null
  actor?: StockActor | null
  orderId?: string | null
  /** Names, when the caller already has them (saves a lookup). */
  productName?: string
  variantName?: string | null
}

/** Write one ledger row. Throws on a database error — callers on the money path catch. */
export async function recordStockMovement(input: MovementInput, db: Db = prisma) {
  let productName = input.productName
  let variantName = input.variantName ?? null
  if (productName === undefined) {
    const p = await db.product.findUnique({ where: { id: input.productId }, select: { name: true } })
    productName = p?.name ?? '(deleted product)'
  }
  if (input.variantId && input.variantName === undefined) {
    const v = await db.productVariant.findUnique({ where: { id: input.variantId }, select: { name: true } })
    variantName = v?.name ?? null
  }
  return db.stockMovement.create({
    data: {
      productId: input.productId,
      variantId: input.variantId ?? null,
      productName,
      variantName,
      delta: input.delta,
      resultingLevel: input.resultingLevel,
      reason: input.reason,
      note: input.note?.trim() ? input.note.trim().slice(0, 500) : null,
      actorId: input.actor?.id ?? null,
      actorEmail: input.actor?.email ?? null,
      orderId: input.orderId ?? null,
    },
  })
}

/**
 * The low-stock alert level for a product: its own override when set, else
 * the store-wide level (Settings -> Storefront).
 */
export function lowStockLevel(product: { lowStockThreshold?: number | null } | null | undefined, storeLevel: number): number {
  const own = product?.lowStockThreshold
  return typeof own === 'number' && Number.isInteger(own) && own >= 0 ? own : storeLevel
}

export type AdjustResult =
  | { ok: true; level: number; movementId: string }
  | { ok: false; status: number; error: string }

/**
 * Admin "Adjust stock": add or take units from one size (or from a product
 * sold without sizes), with a reason and a note, as one transaction — the
 * level change and its ledger row land together or not at all.
 *
 * Taking more than is on hand is refused (stock never goes below zero); the
 * check and the write are one guarded statement, so a sale landing at the
 * same moment cannot slip under it.
 */
export async function adjustStock(args: {
  productId: string
  variantId?: string | null
  delta: number
  reason: ManualStockReason
  note: string
  actor: StockActor
}): Promise<AdjustResult> {
  const { productId, delta } = args
  const variantId = args.variantId || null
  if (!Number.isInteger(delta) || delta === 0) return { ok: false, status: 400, error: 'Enter a whole number of units to add or take (not 0).' }

  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { name: true, variants: { select: { id: true, name: true } } },
  })
  if (!product) return { ok: false, status: 404, error: 'Product not found' }
  const variant = variantId ? product.variants.find((v) => v.id === variantId) : null
  if (variantId && !variant) return { ok: false, status: 404, error: 'That size does not belong to this product' }
  if (!variantId && product.variants.length > 0) {
    return { ok: false, status: 400, error: 'This product is sold in sizes — pick the size to adjust.' }
  }

  const out = await prisma.$transaction(async (tx) => {
    const where = delta < 0 ? { inventory: { gte: -delta } } : {}
    const res = variantId
      ? await tx.productVariant.updateMany({ where: { id: variantId, ...where }, data: { inventory: { increment: delta } } })
      : await tx.product.updateMany({ where: { id: productId, ...where }, data: { inventory: { increment: delta } } })
    if (res.count === 0) return null
    const level = variantId
      ? (await tx.productVariant.findUniqueOrThrow({ where: { id: variantId }, select: { inventory: true } })).inventory
      : (await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { inventory: true } })).inventory
    const m = await recordStockMovement(
      {
        productId,
        variantId,
        productName: product.name,
        variantName: variant?.name ?? null,
        delta,
        resultingLevel: level,
        reason: args.reason,
        note: args.note,
        actor: args.actor,
      },
      tx,
    )
    if (variantId) {
      // Product.inventory is derived from its sizes (lib/product-stock.ts).
      await tx.$executeRaw`UPDATE products SET inventory = (SELECT COALESCE(SUM(GREATEST(inventory, 0)), 0) FROM product_variants WHERE "productId" = ${productId}) WHERE id = ${productId}`
    }
    return { level, movementId: m.id }
  })
  revalidateCatalog()
  if (!out) return { ok: false, status: 409, error: `Not enough stock to take ${-delta} — the level would go below zero.` }
  return { ok: true, ...out }
}

/** Filters shared by the admin stock-movement list and its CSV export. */
export interface MovementFilters {
  q?: string
  reason?: string
  from?: string
  to?: string
  productId?: string
}

export function movementWhere(f: MovementFilters): Prisma.StockMovementWhereInput {
  const where: Prisma.StockMovementWhereInput = {}
  if (f.productId) where.productId = f.productId
  if (f.reason && (STOCK_REASONS as readonly string[]).includes(f.reason)) where.reason = f.reason as StockMovementReason
  const q = f.q?.trim()
  if (q) {
    where.OR = [
      { productName: { contains: q, mode: 'insensitive' } },
      { variantName: { contains: q, mode: 'insensitive' } },
      { note: { contains: q, mode: 'insensitive' } },
      { actorEmail: { contains: q, mode: 'insensitive' } },
      { orderId: q },
    ]
  }
  const from = parseDateOnly(f.from)
  const to = parseDateOnly(f.to, { endOfDay: true })
  if (from || to) where.createdAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }
  return where
}
