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
}

export const NON_MEMBER: MemberPricing = { isMember: false, discountPct: 0, tierLabel: null }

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
  price: number
  memberPrice?: number | null
}

/**
 * The "from" pair for a product: the cheapest sellable size's regular price
 * and that member's price for it. Null when nothing is sellable.
 */
export function memberDisplay(
  product: Priced & { variants?: Priced[] | null },
  pricing: Pick<MemberPricing, 'isMember' | 'discountPct'>,
): { list: number; member: number } | null {
  const variants = product.variants ?? []
  const options: Priced[] = variants.length > 0 ? sellableVariants(variants) : product.price > 0 ? [product] : []
  if (options.length === 0) return null
  let best: { list: number; member: number } | null = null
  for (const o of options) {
    const m = memberUnitPrice(o.price, o.memberPrice, pricing)
    if (!best || m < best.member) best = { list: o.price, member: m }
  }
  return best
}
