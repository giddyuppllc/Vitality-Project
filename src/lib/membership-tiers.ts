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
    /** Short form used in running copy while the name is the default. */
    shortLabel: 'Guest',
    /** Invoice / email plan name while the name is the default. */
    planName: 'Guest',
    tagline: '',
  },
  CLUB: {
    monthlyPriceCents: 2500,
    permanentDiscountPct: 5,
    freePeptideCreditsPerPeriod: 0,
    freeBacAndSyringes: true,
    freeShipping: false,
    label: 'Vital',
    /** Short form used in running copy while the name is the default. */
    shortLabel: 'Vital',
    /** Invoice / email plan name while the name is the default. */
    planName: 'Vital Membership',
    tagline: 'Level 1 · For the curious.',
  },
  PLUS: {
    monthlyPriceCents: 15000,
    permanentDiscountPct: 10,
    freePeptideCreditsPerPeriod: 1,
    freeBacAndSyringes: true,
    freeShipping: true,
    label: 'Vital Plus',
    /** Short form used in running copy while the name is the default. */
    shortLabel: 'Vital Plus',
    /** Invoice / email plan name while the name is the default. */
    planName: 'Vital Plus Membership',
    tagline: 'Level 2 · For the ambitious.',
  },
  PREMIUM: {
    monthlyPriceCents: 25000,
    permanentDiscountPct: 15,
    freePeptideCreditsPerPeriod: 3,
    freeBacAndSyringes: true,
    freeShipping: true,
    label: 'Vital Elite',
    /** Short form used in running copy while the name is the default. */
    shortLabel: 'Vital Elite',
    /** Invoice / email plan name while the name is the default. */
    planName: 'Vital Elite Membership',
    tagline: 'Level 3 · For those dedicated to success.',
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

/**
 * The membership billing line's size per tier, found by SKU (stable) so a
 * tier rename never orphans it. LEGACY_PLAN_NAMES are the built-in names the
 * rows had before the 2026-12-30 rename (Club / Plus / Premium Stacks), for
 * rows made before SKUs were set.
 */
export const MEMBERSHIP_TIER_SKUS = { CLUB: 'VP-MEM-CLUB', PLUS: 'VP-MEM-PLUS', PREMIUM: 'VP-MEM-PREMIUM' } as const
export const LEGACY_PLAN_NAMES = { CLUB: 'Vitality Club', PLUS: 'Vitality Plus', PREMIUM: 'Vitality Premium Stacks' } as const

/** The membership size for a tier: by SKU, then the current plan name, then the pre-rename name. */
export function findMembershipVariant<V extends { name: string; sku?: string | null }>(
  variants: V[],
  tier: 'CLUB' | 'PLUS' | 'PREMIUM',
  planName: string,
): V | undefined {
  return (
    variants.find((v) => v.sku === MEMBERSHIP_TIER_SKUS[tier]) ??
    variants.find((v) => v.name === planName) ??
    variants.find((v) => v.name === TIER_BENEFITS[tier].planName) ??
    variants.find((v) => v.name === LEGACY_PLAN_NAMES[tier])
  )
}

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
  /** Display name (admin-editable; TIER_BENEFITS label is the default). */
  label: string
  /** One-line description under the name on the tier cards (admin-editable). */
  tagline: string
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
  /**
   * Perks listed on the membership page under the figures that come from the
   * values above (discount, free peptides, BAC water). Admin-editable;
   * DEFAULT_TIER_PERKS until changed.
   */
  perks: string[]
  /** Open to new signups. Existing members keep their benefits either way. */
  active: boolean
}

/** The membership page's built-in perks per tier (the store copy as shipped). */
export const DEFAULT_TIER_PERKS: Record<TierKey, string[]> = {
  NONE: [],
  CLUB: [
    'VP community and member directory: meet complementary businesses and build deals as your network grows',
    'Full access to the VP Classroom: courses and FAQs',
    'Monthly live Q&A with Kevin Bay, world-class performance trainer to professional athletes',
  ],
  PLUS: ['Plus-only promos and member drops', 'Foundations course and a custom remote training program', 'AI assistant with a monthly token allowance'],
  PREMIUM: ['Elite-only promos and first pick of partner deals', 'Coaching call with Kevin twice a month', 'Custom nutrition planning and tracking', 'AI assistant with the largest token allowance'],
}
export const TIER_PERKS_MAX = 12
export const TIER_PERK_MAX_CHARS = 120

/** Stored perks text (one per line) → list; null/blank = the default list. */
export function perksFromText(tier: TierKey, text: string | null | undefined): string[] {
  const lines = (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  return lines.length ? lines.slice(0, TIER_PERKS_MAX) : DEFAULT_TIER_PERKS[tier]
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

/**
 * Display names by tier key. The keys (CLUB/PLUS/PREMIUM) never change; the
 * names are edited at /admin/membership. Server code reads the live names
 * with getTierLabels() (lib/tier-benefits.ts); client components read them
 * with useTierLabels() (components/tier-labels.tsx), fed by the root layout.
 */
export type TierLabels = Record<TierKey, string>

export const DEFAULT_TIER_LABELS: TierLabels = {
  NONE: TIER_BENEFITS.NONE.label,
  CLUB: TIER_BENEFITS.CLUB.label,
  PLUS: TIER_BENEFITS.PLUS.label,
  PREMIUM: TIER_BENEFITS.PREMIUM.label,
}

/** A tier's name for any string key; unknown keys fall back to `fallback`. */
export function tierLabelOf(labels: TierLabels, tier: string | null | undefined, fallback = 'Membership'): string {
  return tier && tier in labels ? labels[tier as TierKey] : fallback
}

/** "A, B and C" — for copy that lists the tiers by name. */
export function joinNames(names: string[], conj = 'and'): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} ${conj} ${names[names.length - 1]}`
}

export const TIER_LABEL_MAX = 40
export const TIER_TAGLINE_MAX = 120

/**
 * Validate the paid tiers' display names: 1–40 characters after trimming and
 * unique across tiers (case-insensitive). Returns an error message or null.
 */
export function tierLabelProblem(labels: Record<PaidTier, string>): string | null {
  const seen = new Map<string, PaidTier>()
  for (const t of PAID_TIERS) {
    const v = (labels[t] ?? '').trim()
    if (v.length < 1) return 'Each tier needs a name.'
    if (v.length > TIER_LABEL_MAX) return `Tier names are at most ${TIER_LABEL_MAX} characters.`
    const k = v.toLowerCase()
    const other = seen.get(k)
    if (other) return `“${v}” is already the name of another tier. Each tier needs its own name.`
    seen.set(k, t)
  }
  return null
}

/**
 * Running-copy form of a tier's name ("Club 5%, Plus 10%"). While the admin
 * has not renamed the tier it is the built-in short form, so the default
 * copy reads exactly as before; once renamed it is the new name.
 */
export function tierShortName(tier: TierKey, label: string): string {
  return label === TIER_BENEFITS[tier].label ? TIER_BENEFITS[tier].shortLabel : label
}

/**
 * Plan name on invoices and membership emails ("Vitality Club"). The built-in
 * plan name while the tier keeps its default name; the new name once renamed.
 */
export function tierPlanName(tier: string | null | undefined, labels: TierLabels): string {
  if (!tier || !(tier in labels)) return 'Membership'
  const t = tier as TierKey
  return labels[t] === TIER_BENEFITS[t].label ? TIER_BENEFITS[t].planName : labels[t]
}
