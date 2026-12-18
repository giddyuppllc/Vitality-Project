// Pure data (no prisma import) so client components can read tier labels.
// Re-exported unchanged from lib/membership.ts.
/**
 * Membership tier benefits — single source of truth.
 * Used at checkout to apply discounts and freebies.
 */
export const TIER_BENEFITS = {
  NONE: {
    monthlyPriceCents: 0,
    permanentDiscountPct: 0,
    freePeptideCreditsPerPeriod: 0,
    freeBacAndSyringes: false,
    freeShipping: false,
    label: 'Guest',
  },
  CLUB: {
    monthlyPriceCents: 2500,
    permanentDiscountPct: 5,
    freePeptideCreditsPerPeriod: 0,
    freeBacAndSyringes: false,
    freeShipping: false,
    label: 'The Club',
  },
  PLUS: {
    monthlyPriceCents: 15000,
    permanentDiscountPct: 10,
    freePeptideCreditsPerPeriod: 1,
    freeBacAndSyringes: true,
    freeShipping: true,
    label: 'Plus',
  },
  PREMIUM: {
    monthlyPriceCents: 25000,
    permanentDiscountPct: 15,
    freePeptideCreditsPerPeriod: 3,
    freeBacAndSyringes: true,
    freeShipping: true,
    label: 'Premium Stacks',
  },
} as const

/**
 * What the membership page may claim, derived from the tiers above so the copy
 * can't promise more than checkout gives (it said "up to 25%" and "free
 * shipping on every tier"; the top tier is 15% and The Club pays shipping).
 */
export const MAX_MEMBER_DISCOUNT_PCT = Math.max(
  ...Object.values(TIER_BENEFITS).map((t) => t.permanentDiscountPct),
)

export const FREE_SHIPPING_TIERS = Object.values(TIER_BENEFITS)
  .filter((t) => t.freeShipping)
  .map((t) => t.label)
  .join(' and ')

/** The paid tiers, cheapest first. */
export const PAID_TIERS = ['CLUB', 'PLUS', 'PREMIUM'] as const
export type PaidTier = (typeof PAID_TIERS)[number]
export type TierKey = keyof typeof TIER_BENEFITS

/**
 * A tier's live benefits: TIER_BENEFITS (the default starting point) with
 * the admin's overrides from /admin/membership applied. Built by
 * getTierBenefits() (lib/tier-benefits.ts, server only); this type and the
 * helpers below are pure so client components can take it as a prop.
 */
export interface TierBenefit {
  tier: TierKey
  label: string
  monthlyPriceCents: number
  permanentDiscountPct: number
  freePeptideCreditsPerPeriod: number
  freeBacAndSyringes: boolean
  freeShipping: boolean
  /** Monthly .vip store-credit reward (vip_tier_rewards). */
  monthlyCreditCents: number
  /** Purchase points multiplier, 100 = 1× (site_settings vip.points.mult*). */
  pointsMultiplierPct: number
  supplyPerks: string | null
  /** Open to new signups. Existing members keep their benefits either way. */
  active: boolean
}
export type TierBenefitsMap = Record<TierKey, TierBenefit>

/**
 * What the membership page may claim, from the LIVE tier values: the best
 * discount among tiers open to signups, and which of them ship free.
 */
export function membershipClaims(tiers: TierBenefitsMap): { maxDiscountPct: number; freeShippingTiers: string } {
  const open = PAID_TIERS.map((t) => tiers[t]).filter((t) => t.active)
  return {
    maxDiscountPct: Math.max(0, ...open.map((t) => t.permanentDiscountPct)),
    freeShippingTiers: open.filter((t) => t.freeShipping).map((t) => t.label).join(' and '),
  }
}
