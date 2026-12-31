/**
 * The Vitality Project — single source of truth for cart pricing.
 *
 * This module is the ONLY place in the codebase that computes a priced
 * cart total. The cart page, the checkout page, the checkout submit
 * endpoint, the discount preview — all call `computeCartTotal()`. There
 * is no other path. If the math is wrong here, it's wrong everywhere
 * consistently; we never have a "cart says X / checkout charges Y" mismatch.
 *
 * Input: cart line refs only — `{ productId, variantId?, quantity }`.
 * The caller does NOT supply prices. We look up every line's price from
 * the live database, run it through the bundle-discount pipeline, apply
 * member discounts, and return the priced cart.
 */

import { prisma } from '@/lib/prisma'
import { calculateBundleDiscount } from '@/lib/bundle-discount'
import { getVolumeConfig } from '@/lib/volume-tiers'
import { getActiveStacks } from '@/lib/stacks'
import { priceStackSets, type AppliedStack, type StackDeal } from '@/lib/stack-pricing'
import { getUserMembership, calculateMemberDiscount } from '@/lib/membership'
import { memberUnitPrice, promoUnitPrice } from '@/lib/member-price'
import { getPromoPricing } from '@/lib/promotions'
import { lineName, resolveUnit } from '@/lib/product-price'
import type { MembershipTier } from '@prisma/client'

/**
 * A cart line the checkouts refuse to sell (product missing/inactive, a
 * variant that isn't one of the product's variants, no price set). The
 * checkouts answer 400 with this message.
 */
export class UnorderableLineError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnorderableLineError'
  }
}

export interface CartRef {
  productId: string
  variantId?: string | null
  quantity: number
}

export interface PricedLine {
  productId: string
  variantId: string | null
  /** Name as it should appear in cart UI, including variant suffix
   *  (e.g., "Retatrutide — 20 mg"). Falls back to product name if no variant. */
  name: string
  slug: string
  /** Single product image URL for cart thumbnails, or null. */
  image: string | null
  /** Unit price in cents, sourced from the variant if specified, else the product's base price. */
  unitPrice: number
  quantity: number
  /** unitPrice * quantity */
  lineTotal: number
  /** ACTIVE / DRAFT / ARCHIVED status of the underlying product. */
  productStatus: string
  /** The member price set for this size in admin, when there is one (cents). */
  memberPrice?: number | null
  /** true if the line can actually be ordered (ACTIVE + (no variant OR variant exists)). */
  available: boolean
  /** Why available is false, if applicable. */
  reason?: 'archived' | 'product-not-found' | 'variant-not-found' | 'variant-required' | 'price-unset'
}

export interface PricedCart {
  lines: PricedLine[]
  /** Sum of every available line's lineTotal. */
  subtotal: number
  /** Bundle discount details from calculateBundleDiscount(). */
  bundle: {
    qualifyingCount: number
    discountPct: number
    discountCents: number
    tierLabel: string | null
    nextTier: { remaining: number; pct: number } | null
  }
  /** Stack & bundle set prices (lib/stack-pricing): complete sets in the cart. */
  stacks: {
    discountCents: number
    applied: AppliedStack[]
  }
  /** Permanent membership discount applied to the full subtotal. */
  member: {
    tier: MembershipTier
    discountCents: number
    /** Free-peptide credits the member has left this cycle. */
    peptideCreditsAvailable: number
    /** How many credits this cart redeems (priciest eligible units first). */
    peptideCreditsApplied: number
    /** Value of the credited (now-free) peptide units, in cents. */
    creditDiscountCents: number
  }
  /** Live promotions (lib/promotions): the extra % / fixed promo prices, per unit. */
  promo: {
    discountCents: number
    /** Names of the promotions in effect. */
    labels: string[]
    /** Purchase points multiplier from promos, 100 = none. */
    pointsMultiplierPct: number
  }
  /** Shipping is free: the member's tier ships free, or a free-shipping promo is live for them. */
  freeShipping: boolean
  totalDiscount: number
  /** Final cart total after both discounts (shipping/tax are applied later
   *  at checkout because they need address + zip). */
  total: number
  /** Number of lines flagged unavailable (archived, missing). UI should
   *  prompt the customer to remove them. */
  unavailableCount: number
}

/**
 * Compute the priced cart given a list of refs and an optional userId for
 * membership lookup. Anonymous (no userId) carts get bundle discounts but
 * no member discount.
 */
export async function computeCartTotal(
  refs: CartRef[],
  opts: { userId?: string | null } = {},
): Promise<PricedCart> {
  if (refs.length === 0) {
    return emptyCart()
  }

  // 1. Pull every referenced product + its variants + first image, in one query.
  const productIds = Array.from(new Set(refs.map((r) => r.productId)))
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: {
      id: true,
      name: true,
      slug: true,
      price: true,
      memberPrice: true,
      status: true,
      category: { select: { slug: true } },
      // Every photo with its size: a line shows its size's own photo when it has one.
      images: { orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { url: true, variantId: true } },
      variants: { select: { id: true, name: true, price: true, memberPrice: true } },
    },
  })
  const productById = new Map(products.map((p) => [p.id, p]))

  // 2. Build priced lines.
  const lines: PricedLine[] = refs.map((ref) => {
    const p = productById.get(ref.productId)
    if (!p) {
      return {
        productId: ref.productId,
        variantId: ref.variantId ?? null,
        name: '(removed)',
        slug: '',
        image: null,
        unitPrice: 0,
        quantity: ref.quantity,
        lineTotal: 0,
        productStatus: 'UNKNOWN',
        available: false,
        reason: 'product-not-found',
      }
    }
    // Which size this line buys (lib/product-price resolveUnit — the same
    // rule both checkouts use). A product sold in sizes must be bought in a
    // size; a legacy line without one resolves when there is only one size.
    const unit = resolveUnit(p, ref.variantId)
    if (!unit.ok) {
      return {
        productId: p.id,
        variantId: unit.reason === 'variant-not-found' ? (ref.variantId ?? null) : null,
        name: p.name,
        slug: p.slug,
        image: p.images.find((i) => !i.variantId)?.url ?? p.images[0]?.url ?? null,
        unitPrice: 0,
        quantity: ref.quantity,
        lineTotal: 0,
        productStatus: p.status,
        available: false,
        reason: unit.reason,
      }
    }
    const variant = unit.variant
    const lineImage = (variant && p.images.find((i) => i.variantId === variant.id)?.url) || p.images.find((i) => !i.variantId)?.url || p.images[0]?.url || null
    if (p.status !== 'ACTIVE') {
      const unitPrice = unit.price
      return {
        productId: p.id,
        variantId: variant?.id ?? null,
        name: lineName(p.name, variant),
        slug: p.slug,
        image: lineImage,
        unitPrice,
        quantity: ref.quantity,
        lineTotal: unitPrice * ref.quantity,
        productStatus: p.status,
        available: false,
        reason: 'archived',
      }
    }
    const unitPrice = unit.price
    // `??` falls back on null/undefined but NOT on 0, so a variant saved with
    // no price resolves to 0 and the line sells for nothing. Two live variants
    // were in that state (Glutathione 1000mg with stock on hand). Falling back
    // to the product price would silently charge a figure nobody set for this
    // variant, so the line is refused instead — an item that cannot be bought
    // is recoverable, an item sold for $0 is not.
    //
    // Member freebies are unaffected: those are pushed straight onto the order
    // in checkout, never priced through here.
    if (unitPrice <= 0) {
      return {
        productId: p.id,
        variantId: variant?.id ?? null,
        name: lineName(p.name, variant),
        slug: p.slug,
        image: lineImage,
        unitPrice: 0,
        quantity: ref.quantity,
        lineTotal: 0,
        productStatus: p.status,
        available: false,
        reason: 'price-unset',
      }
    }
    return {
      productId: p.id,
      variantId: variant?.id ?? null,
      name: lineName(p.name, variant),
      slug: p.slug,
      image: lineImage,
      unitPrice,
      quantity: ref.quantity,
      lineTotal: unitPrice * ref.quantity,
      productStatus: p.status,
      memberPrice: variant ? variant.memberPrice : p.memberPrice,
      available: true,
    }
  })

  // 3. Discounts — only consider available lines.
  const availableLines = lines.filter((l) => l.available)
  const subtotal = availableLines.reduce((s, l) => s + l.lineTotal, 0)

  // Membership tier — drives the subscriber-only bundle tier table + member discount.
  const membership = opts.userId
    ? await getUserMembership(opts.userId)
    : { tier: 'NONE' as MembershipTier }
  const isSubscriber = membership.tier !== 'NONE'

  // ── Membership peptide credits ──────────────────────────────────────
  // Active Plus/Premium members get N free-peptide credits per cycle. Each
  // credit zeroes ONE unit of an eligible peptide; we apply to the priciest
  // units first to maximize member value. Supplies, stacks, the membership
  // line, and sample packs are not credit-eligible. The actual decrement
  // happens at order placement — here we only price the redemption for display.
  const mRow = 'membership' in membership ? membership.membership : null
  const peptideCreditsAvailable =
    mRow && mRow.status === 'ACTIVE'
      ? Math.max(0, mRow.freePeptideCreditsThisPeriod - mRow.freePeptidesUsedThisPeriod)
      : 0
  const CREDIT_INELIGIBLE = new Set(['supplies', 'stacks'])
  const creditUnits: Array<{ line: number; price: number }> = []
  availableLines.forEach((l, idx) => {
    const catSlug = productById.get(l.productId)?.category?.slug ?? ''
    if (CREDIT_INELIGIBLE.has(catSlug) || l.slug.includes('membership') || l.slug.includes('sample')) return
    for (let i = 0; i < l.quantity; i++) creditUnits.push({ line: idx, price: l.unitPrice })
  })
  creditUnits.sort((a, b) => b.price - a.price)
  const peptideCreditsApplied = Math.min(peptideCreditsAvailable, creditUnits.length)
  const credited = creditUnits.slice(0, peptideCreditsApplied)
  const creditDiscountCents = credited.reduce((s, u) => s + u.price, 0)
  const creditedPerLine = new Map<number, number>()
  for (const u of credited) creditedPerLine.set(u.line, (creditedPerLine.get(u.line) ?? 0) + 1)

  // Member pricing on what they actually pay (the non-credited units):
  //  - a size with a member price set in admin → (regular − member) per unit;
  //  - every other unit → the tier's % on their total, exactly as before.
  const discountPct = 'benefits' in membership ? membership.benefits.permanentDiscountPct : 0
  const pricingCtx = { isMember: isSubscriber, discountPct }
  // Promotions for this shopper (same resolution as the price tags:
  // getMemberPricing → /api/membership/pricing).
  const promo = await getPromoPricing(membership.tier)
  let fixedMemberCents = 0
  let percentBase = 0
  let promoDiscountCents = 0
  const stackLines = availableLines.map((l, idx) => ({
    productId: l.productId,
    variantId: l.variantId,
    paidUnits: Math.max(0, l.quantity - (creditedPerLine.get(idx) ?? 0)),
    payUnitCents: l.unitPrice,
  }))
  availableLines.forEach((l, idx) => {
    const paidUnits = l.quantity - (creditedPerLine.get(idx) ?? 0)
    if (paidUnits <= 0) return
    const explicit = isSubscriber && l.memberPrice != null && l.memberPrice > 0 && l.memberPrice < l.unitPrice
    if (explicit) fixedMemberCents += (l.unitPrice - memberUnitPrice(l.unitPrice, l.memberPrice, pricingCtx)) * paidUnits
    else percentBase += l.unitPrice * paidUnits
    // Promo part, per unit, on top of the member unit price: exactly the
    // difference between the member tag and the promo tag the shopper saw.
    const memberUnit = memberUnitPrice(l.unitPrice, l.memberPrice, pricingCtx)
    const promoUnit = promoUnitPrice(memberUnit, { productId: l.productId, variantId: l.variantId }, promo)
    promoDiscountCents += (memberUnit - promoUnit) * paidUnits
    stackLines[idx].payUnitCents = promoUnit
  })

  // Stack & bundle set prices, on what the shopper pays after member pricing
  // and promos (lib/stack-pricing). Units used by a set leave the volume tiers.
  const [activeStacks, liveVolumeConfig] = await Promise.all([getActiveStacks(), getVolumeConfig()])
  // Members already pay member pricing, which beats the retail bundle price;
  // unless the admin turns membersToo on, they get no volume % or stack set
  // price on top (owner's call, 2026-12-30).
  const bundleDealsApply = !isSubscriber || liveVolumeConfig.membersToo
  const volumeConfig = bundleDealsApply ? liveVolumeConfig : { ...liveVolumeConfig, tiers: [] }
  const deals: StackDeal[] = activeStacks
    .filter((s) => bundleDealsApply && s.pricing !== 'VOLUME')
    .map((s) => ({
      id: s.id,
      slug: s.slug,
      name: s.name,
      pricing: s.pricing,
      discountPct: s.discountPct,
      setPriceCents: s.setPriceCents,
      components: s.components.map((c) => ({ productId: c.productId, variantId: c.variantId, lockSize: c.lockSize, quantity: c.quantity })),
    }))
  const stackSets = priceStackSets(stackLines, deals)

  // Volume tiers use the category slug; we already loaded that above.
  const bundleItems = availableLines.map((l, idx) => ({
    productId: l.productId,
    categorySlug: productById.get(l.productId)?.category?.slug ?? null,
    price: l.unitPrice,
    quantity: l.quantity - stackSets.consumed[idx],
  }))
  const bundle = calculateBundleDiscount(bundleItems, { subscriber: isSubscriber, config: volumeConfig })
  const memberDiscountCents = fixedMemberCents + calculateMemberDiscount(percentBase, discountPct)
  // The bundle % is computed on every qualifying unit, including units a
  // peptide credit has already made free, so credits + bundle could add up to
  // MORE than the merchandise (a Premium member with 2 credited peptides got
  // $189 off $180). Trim the bundle discount so the cart never discounts past
  // zero; the customer pays exactly what they did (nothing), but the order's
  // discount and the cart's bundle line are no longer larger than the goods.
  let stackDiscountCents = stackSets.discountCents
  let overshoot = Math.max(0, bundle.discountCents + stackDiscountCents + memberDiscountCents + creditDiscountCents + promoDiscountCents - subtotal)
  if (overshoot > 0) {
    const cut = Math.min(bundle.discountCents, overshoot)
    bundle.discountCents -= cut
    overshoot -= cut
  }
  if (overshoot > 0) stackDiscountCents = Math.max(0, stackDiscountCents - overshoot)
  const totalDiscount = bundle.discountCents + stackDiscountCents + memberDiscountCents + creditDiscountCents + promoDiscountCents
  const total = Math.max(0, subtotal - totalDiscount)

  const unavailableCount = lines.filter((l) => !l.available).length

  return {
    lines,
    subtotal,
    bundle: {
      qualifyingCount: bundle.qualifyingCount,
      discountPct: bundle.discountPct,
      discountCents: bundle.discountCents,
      tierLabel: bundle.tierLabel,
      nextTier: bundle.nextTier,
    },
    stacks: { discountCents: stackDiscountCents, applied: stackSets.applied },
    member: {
      tier: membership.tier,
      discountCents: memberDiscountCents,
      peptideCreditsAvailable,
      peptideCreditsApplied,
      creditDiscountCents,
    },
    promo: { discountCents: promoDiscountCents, labels: promo.labels, pointsMultiplierPct: promo.pointsMultiplierPct },
    freeShipping: (isSubscriber && 'benefits' in membership && membership.benefits.freeShipping) || promo.freeShipping,
    totalDiscount,
    total,
    unavailableCount,
  }
}

function emptyCart(): PricedCart {
  return {
    lines: [],
    subtotal: 0,
    bundle: {
      qualifyingCount: 0,
      discountPct: 0,
      discountCents: 0,
      tierLabel: null,
      nextTier: null,
    },
    stacks: { discountCents: 0, applied: [] },
    member: {
      tier: 'NONE' as MembershipTier,
      discountCents: 0,
      peptideCreditsAvailable: 0,
      peptideCreditsApplied: 0,
      creditDiscountCents: 0,
    },
    promo: { discountCents: 0, labels: [], pointsMultiplierPct: 100 },
    freeShipping: false,
    totalDiscount: 0,
    total: 0,
    unavailableCount: 0,
  }
}
