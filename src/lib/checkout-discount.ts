import { prisma } from '@/lib/prisma'
import { validateCoupon } from '@/lib/coupon-validator'
import { computeCartTotal } from '@/lib/pricing'
import { resolveOrderAffiliate } from '@/lib/affiliate-tracking'

/**
 * Discount codes at checkout (card + Zelle).
 *
 * WHY
 * Both checkouts looked the code up and applied `value` directly: every rule
 * an admin can set in /admin/discounts (minimum order, products, categories,
 * customers, new-customer / first-purchase only, members only, loyalty tier,
 * uses per customer) was ignored, and a FREE_SHIPPING or BOGO code took its
 * `value` off as cash instead. The order also stored the code exactly as
 * typed, so "save10" never matched "SAVE10" when counting uses per customer.
 *
 * WHAT THIS DOES
 * Runs the code through validateCoupon (all the rules) and prices it against
 * `base`, the amount after member/bundle discounts — the same base the
 * checkouts already used, so a valid PERCENTAGE / FIXED code is charged
 * exactly as before.
 *
 * An UNKNOWN code returns null rather than an error: customers type
 * affiliate codes into the same box, and those are attributed separately.
 * A code that exists but does not apply throws DiscountCodeError with the
 * reason, so the customer is told instead of silently paying full price.
 *
 * NOT ENFORCED (no behaviour defined anywhere yet — flagged for the owner):
 * `stackable` (codes always stack on the member/bundle discount, as before)
 * and `autoApply`.
 */

export class DiscountCodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DiscountCodeError'
  }
}

export interface PricedDiscountCode {
  id: string
  /** Canonical (upper-case) code — store this on the order. */
  code: string
  maxUses: number | null
  /** Cents off the merchandise. */
  amount: number
  /** FREE_SHIPPING codes waive shipping instead of taking cash off. */
  freeShipping: boolean
}

export function normalizeDiscountCode(raw: string | null | undefined): string | null {
  const c = raw?.trim().toUpperCase()
  return c ? c : null
}

export async function priceDiscountCode(
  raw: string | null | undefined,
  ctx: {
    userId: string | null
    /** Gross merchandise subtotal — what minimum-order rules compare against. */
    subtotal: number
    /** Amount the code is taken off: subtotal after member/bundle discounts. */
    base: number
    items: Array<{ productId: string; quantity: number }>
    /**
     * The priced cart lines. When given and the code is limited to products
     * or categories, the code is taken off only those lines' share of `base`
     * (a 20% BPC-157 code takes 20% off the BPC-157, not the whole order).
     * Without them the whole base is used, as before.
     */
    lines?: Array<{ productId: string; lineTotal: number }>
  },
): Promise<PricedDiscountCode | null> {
  const normalized = normalizeDiscountCode(raw)
  if (!normalized) return null

  const code = await prisma.discountCode.findUnique({ where: { code: normalized }, include: { rule: true } })
  if (!code) return null

  const productIds = Array.from(new Set(ctx.items.map((i) => i.productId)))
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, categoryId: true },
  })
  const categoryIds = Array.from(
    new Set(products.map((p) => p.categoryId).filter((c): c is string => !!c)),
  )

  const check = await validateCoupon(normalized, {
    userId: ctx.userId ?? undefined,
    subtotal: ctx.subtotal,
    productIds,
    categoryIds,
  })
  if (!check.valid) throw new DiscountCodeError(check.error ?? 'This code cannot be used on this order')

  let base = Math.max(0, ctx.base)
  const scopeProducts = code.rule?.productIds ?? []
  const scopeCategories = code.rule?.categoryIds ?? []
  if (ctx.lines && ctx.lines.length > 0 && (scopeProducts.length > 0 || scopeCategories.length > 0)) {
    base = scopedBase(base, ctx.lines, new Map(products.map((p) => [p.id, p.categoryId])), scopeProducts, scopeCategories)
  }
  let amount = 0
  let freeShipping = false
  switch (code.type) {
    case 'PERCENTAGE':
      amount = Math.round(base * (Math.min(100, Math.max(0, code.value)) / 100))
      break
    case 'FIXED':
      amount = Math.min(Math.max(0, code.value), base)
      break
    case 'FREE_SHIPPING':
      freeShipping = true
      break
    case 'BOGO': {
      // Defined by validateCoupon: 50% off when buying 2+ items.
      const units = ctx.items.reduce((n, i) => n + i.quantity, 0)
      if (units < 2) throw new DiscountCodeError('This code needs at least 2 items in the order')
      amount = Math.round(base / 2)
      break
    }
  }

  return { id: code.id, code: code.code, maxUses: code.maxUses, amount: Math.min(amount, base), freeShipping }
}

/**
 * The part of `base` that belongs to the lines a scoped code covers: a line is
 * covered when its product is listed or its category is listed. `base` is the
 * cart after member/bundle/promo discounts, spread over the lines in
 * proportion to their gross totals. Pure.
 */
export function scopedBase(
  base: number,
  lines: Array<{ productId: string; lineTotal: number }>,
  categoryOf: Map<string, string | null>,
  productIds: string[],
  categoryIds: string[],
): number {
  const gross = lines.reduce((s, l) => s + Math.max(0, l.lineTotal), 0)
  if (gross <= 0) return 0
  const covered = lines
    .filter((l) => productIds.includes(l.productId) || (categoryIds.length > 0 && categoryIds.includes(categoryOf.get(l.productId) ?? '')))
    .reduce((s, l) => s + Math.max(0, l.lineTotal), 0)
  return Math.round((Math.max(0, base) * covered) / gross)
}

/**
 * Atomically claim one use (conditional on usedCount < maxUses), so
 * concurrent checkouts can't redeem past the cap. Returns false if the cap
 * was reached in the meantime.
 */
export async function claimDiscountCodeUse(code: { id: string; maxUses: number | null }): Promise<boolean> {
  if (code.maxUses == null) {
    await prisma.discountCode.update({ where: { id: code.id }, data: { usedCount: { increment: 1 } } })
    return true
  }
  const { count } = await prisma.discountCode.updateMany({
    where: { id: code.id, usedCount: { lt: code.maxUses } },
    data: { usedCount: { increment: 1 } },
  })
  return count > 0
}

/**
 * What a code would do to this cart, BEFORE the order is placed (the Apply
 * button on the cart and checkout pages).
 *
 * It prices the cart through the same engine and the same priceDiscountCode
 * call, on the same base, as /api/checkout-zelle — so the discount shown here
 * is the discount the order is charged. Nothing is claimed: the code is
 * checked again, and its use claimed atomically, when the order is placed.
 *
 * Results:
 *   applied  — a discount code that applies; amount off and the new total
 *   referral — not a discount code but a live affiliate code: the order is
 *              credited to that affiliate (no money off)
 *   invalid  — with the reason (expired, minimum not met, unknown, …)
 */
export type DiscountPreview =
  | {
      status: 'applied'
      code: string
      amountCents: number
      freeShipping: boolean
      /** Cart total after member/bundle/promo discounts, before this code. */
      totalBeforeCents: number
      /** Cart total after this code (shipping and tax still to come). */
      totalAfterCents: number
    }
  | { status: 'referral'; code: string }
  | { status: 'invalid'; code: string; reason: string }

export async function previewDiscountCode(
  raw: string,
  ctx: {
    userId: string | null
    email?: string | null
    items: Array<{ productId: string; variantId?: string | null; quantity: number }>
  },
): Promise<DiscountPreview> {
  const code = normalizeDiscountCode(raw) ?? ''
  if (!code) return { status: 'invalid', code, reason: 'Enter a code' }

  const priced = await computeCartTotal(
    ctx.items.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity })),
    { userId: ctx.userId },
  )
  if (priced.lines.length === 0 || priced.unavailableCount > 0) {
    return { status: 'invalid', code, reason: 'Remove unavailable items from your cart first' }
  }
  const before = priced.subtotal - priced.totalDiscount

  let pricedCode: PricedDiscountCode | null
  try {
    pricedCode = await priceDiscountCode(code, {
      userId: ctx.userId,
      subtotal: priced.subtotal,
      base: before,
      items: ctx.items,
      lines: priced.lines.filter((l) => l.available),
    })
  } catch (err) {
    if (err instanceof DiscountCodeError) return { status: 'invalid', code, reason: err.message }
    throw err
  }

  if (!pricedCode) {
    const aff = await resolveOrderAffiliate(code, { userId: ctx.userId, email: ctx.email ?? null })
    if (aff) return { status: 'referral', code }
    return { status: 'invalid', code, reason: "We don't recognise that code" }
  }

  return {
    status: 'applied',
    code: pricedCode.code,
    amountCents: pricedCode.amount,
    freeShipping: pricedCode.freeShipping,
    totalBeforeCents: Math.max(0, before),
    totalAfterCents: Math.max(0, before - pricedCode.amount),
  }
}
