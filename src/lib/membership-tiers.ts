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
