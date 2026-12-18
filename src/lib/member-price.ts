/**
 * What an ACTIVE member pays — one rule shared by the checkout engine
 * (lib/pricing), every price shown in the store, and the .vip catalogue.
 *
 *   - Not a member (tier NONE)          → the regular price.
 *   - The size has a member price set   → that price (when it's below regular).
 *   - Otherwise                          → the tier's % off, rounded to the cent.
 *
 * Member prices are set per size in /admin/pricing. Pure module: safe in
 * client components.
 */
import { sellableVariants } from './display-price'

export interface MemberPricing {
  /** True for an ACTIVE paid membership. */
  isMember: boolean
  /** The tier's fallback percentage (5 / 10 / 15). */
  discountPct: number
  /** Tier label for UI ("Plus"). */
  tierLabel: string | null
  /** Promotions running for this shopper right now (lib/promotions). */
  promo?: PromoPricing | null
}

/**
 * The promotions that apply to one shopper, already resolved by the stacking
 * rule (lib/promotions.ts). Applied on top of member pricing, per unit:
 *   1. member unit price (above);
 *   2. a FIXED promo price for that size (or for the whole product) replaces
 *      it when lower;
 *   3. the extra % off comes off what is left, rounded to the cent.
 */
export interface PromoPricing {
  /** Extra whole-percent off (0 = none). */
  extraPct: number
  /** Fixed unit prices: `${productId}:${variantId}` or `${productId}:` (every size). */
  fixed: Record<string, number>
  freeShipping: boolean
  /** Purchase points multiplier from promos, 100 = none. */
  pointsMultiplierPct: number
  /** Names of the promotions in effect, for the cart line. */
  labels: string[]
}

export const NO_PROMO: PromoPricing = { extraPct: 0, fixed: {}, freeShipping: false, pointsMultiplierPct: 100, labels: [] }

export const NON_MEMBER: MemberPricing = { isMember: false, discountPct: 0, tierLabel: null }

export interface UnitRef {
  productId?: string | null
  variantId?: string | null
}

/** A promo's fixed price for this unit, if any. */
export function promoFixedPrice(ref: UnitRef, promo: PromoPricing | null | undefined): number | null {
  if (!promo || !ref.productId) return null
  const hit = promo.fixed[`${ref.productId}:${ref.variantId ?? ''}`] ?? promo.fixed[`${ref.productId}:`]
  return hit != null && hit > 0 ? hit : null
}

/** Apply the shopper's promotions to a unit already at its member price. */
export function promoUnitPrice(memberUnit: number, ref: UnitRef, promo: PromoPricing | null | undefined): number {
  if (!promo || memberUnit <= 0) return memberUnit
  let unit = memberUnit
  const fixed = promoFixedPrice(ref, promo)
  if (fixed != null && fixed < unit) unit = fixed
  if (promo.extraPct > 0) unit = Math.round((unit * (100 - promo.extraPct)) / 100)
  return unit
}

/**
 * What this shopper pays for one unit: member price, then promotions. The
 * cart engine (lib/pricing computeCartTotal) charges exactly this per unit.
 */
export function shopperUnitPrice(
  listCents: number,
  memberPriceCents: number | null | undefined,
  pricing: Pick<MemberPricing, 'isMember' | 'discountPct' | 'promo'>,
  ref: UnitRef = {},
): number {
  return promoUnitPrice(memberUnitPrice(listCents, memberPriceCents, pricing), ref, pricing.promo)
}

export function memberUnitPrice(
  listCents: number,
  memberPriceCents: number | null | undefined,
  pricing: Pick<MemberPricing, 'isMember' | 'discountPct'>,
): number {
  if (!pricing.isMember || listCents <= 0) return listCents
  if (memberPriceCents != null && memberPriceCents > 0 && memberPriceCents < listCents) return memberPriceCents
  if (pricing.discountPct > 0) return Math.round((listCents * (100 - pricing.discountPct)) / 100)
  return listCents
}

interface Priced {
  id?: string
  price: number
  memberPrice?: number | null
}

/**
 * The "from" pair for a product: the cheapest sellable size's regular price
 * and that member's price for it. Null when nothing is sellable.
 */
export function memberDisplay(
  product: Priced & { variants?: Priced[] | null },
  pricing: Pick<MemberPricing, 'isMember' | 'discountPct' | 'promo'>,
): { list: number; member: number } | null {
  const variants = product.variants ?? []
  const hasSizes = variants.length > 0
  const options: Priced[] = hasSizes ? sellableVariants(variants) : product.price > 0 ? [product] : []
  if (options.length === 0) return null
  let best: { list: number; member: number } | null = null
  for (const o of options) {
    const ref = { productId: product.id, variantId: hasSizes ? o.id : null }
    const m = shopperUnitPrice(o.price, o.memberPrice, pricing, ref)
    if (!best || m < best.member) best = { list: o.price, member: m }
  }
  return best
}
