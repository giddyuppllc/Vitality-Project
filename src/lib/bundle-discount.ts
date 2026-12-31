/**
 * Volume bundle discount for peptide cart items — applies to everyone.
 *
 * Built-in tier (counted by qualifying-item quantity, including peptides
 * bought as part of a stack which are exploded into individual line items):
 *   3+ items → 25% off the qualifying-item subtotal
 *
 * Active members get member pricing instead; the tiers apply to them only
 * when the admin turns on VolumeConfig.membersToo (lib/pricing).
 *
 * Qualifying categories: actual peptides only.
 * Excluded: stacks-as-SKU (already bundled), supplies (consumables).
 */

export const QUALIFYING_CATEGORY_SLUGS = [
  'weight-loss',
  'repair-recovery',
  'longevity-aesthetics',
  'neuro-mood',
  'sexual-health',
  'body-composition',
  'metabolism',
  'growth-performance',
  'topicals',
  'oral',
] as const

export const EXCLUDED_CATEGORY_SLUGS = ['stacks', 'supplies'] as const

export interface BundleCartItem {
  productId: string
  categorySlug?: string | null
  price: number     // unit price in cents
  quantity: number
}

export interface BundleResult {
  qualifyingCount: number
  qualifyingSubtotal: number
  discountPct: number
  discountCents: number
  tierLabel: string | null
  nextTier: { remaining: number; pct: number } | null
}

export type Tier = { atLeast: number; pct: number }

/**
 * The volume tiers and which categories count toward them. Admin-editable at
 * /admin/stacks → Volume tiers (lib/volume-tiers, site_settings
 * "pricing.volumeTiers"); DEFAULT_VOLUME_CONFIG is the built-in table used
 * until the owner changes it.
 */
export interface VolumeConfig {
  /** Any order; the best tier reached wins. Empty = no volume discount. */
  tiers: Tier[]
  /** Category slugs whose units count. */
  qualifyingCategorySlugs: string[]
  /**
   * false (the default): active members do not get the volume tiers or a
   * stack's set price on top of their member pricing, which already beats
   * what a retail shopper pays for a bundle (the owner's call, 2026-12-30).
   * true: members get both, as before.
   */
  membersToo: boolean
}

// Single tier table for retail shoppers. Members keep their member pricing
// and, unless membersToo is on, get no volume % on top (lib/pricing).
export const DEFAULT_VOLUME_CONFIG: VolumeConfig = {
  tiers: [{ atLeast: 3, pct: 25 }],
  qualifyingCategorySlugs: [...QUALIFYING_CATEGORY_SLUGS],
  membersToo: false,
}

const byBest = (tiers: Tier[]) => [...tiers].sort((a, b) => b.atLeast - a.atLeast)

function pickTier(tiers: Tier[], qualifyingCount: number): Tier | null {
  for (const t of byBest(tiers)) if (qualifyingCount >= t.atLeast) return t
  return null
}

function describeTier(t: Tier, top: boolean): string {
  const suffix = top ? "+" : ""
  return `Bundle ${t.pct}% (${t.atLeast}${suffix} peptide${t.atLeast === 1 ? "" : "s"})`
}

/**
 * Calculates the volume discount for a cart based on peptide quantity.
 * The `opts.subscriber` flag is accepted for forward-compat / route
 * compatibility but is unused in the math now that the universal
 * table applies to everyone. `opts.config` is the live table
 * (lib/volume-tiers getVolumeConfig); the built-in one when omitted.
 */
export function calculateBundleDiscount(
  items: BundleCartItem[],
  opts: { subscriber?: boolean; config?: VolumeConfig } = {},
): BundleResult {
  const config = opts.config ?? DEFAULT_VOLUME_CONFIG
  const tiers = config.tiers.filter((t) => t.atLeast >= 1 && t.pct > 0)
  const qualifying = new Set(config.qualifyingCategorySlugs)
  let qualifyingCount = 0
  let qualifyingSubtotal = 0

  for (const item of items) {
    const slug = item.categorySlug ?? ''
    if (!slug) continue
    if (EXCLUDED_CATEGORY_SLUGS.includes(slug as (typeof EXCLUDED_CATEGORY_SLUGS)[number])) continue
    if (!qualifying.has(slug)) continue
    qualifyingCount += item.quantity
    qualifyingSubtotal += item.price * item.quantity
  }

  const winner = pickTier(tiers, qualifyingCount)
  const topAtLeast = Math.max(0, ...tiers.map((t) => t.atLeast))

  let discountPct = 0
  let tierLabel: string | null = null
  let nextTier: { remaining: number; pct: number } | null = null

  if (winner) {
    discountPct = winner.pct
    tierLabel = describeTier(winner, winner.atLeast === topAtLeast)
    const better = tiers.filter((t) => t.pct > winner.pct && t.atLeast > qualifyingCount).sort((a, b) => a.atLeast - b.atLeast)[0]
    if (better) nextTier = { remaining: better.atLeast - qualifyingCount, pct: better.pct }
  } else if (qualifyingCount > 0 && tiers.length > 0) {
    // Below the lowest tier — show what's needed to reach it
    const first = [...tiers].sort((a, b) => a.atLeast - b.atLeast)[0]
    nextTier = { remaining: first.atLeast - qualifyingCount, pct: first.pct }
  }

  const discountCents = Math.round(qualifyingSubtotal * (discountPct / 100))

  return {
    qualifyingCount,
    qualifyingSubtotal,
    discountPct,
    discountCents,
    tierLabel,
    nextTier,
  }
}

/**
 * Pretty-print the next-tier nudge for cart UIs.
 */
export function formatNextTierMessage(result: BundleResult): string | null {
  if (!result.nextTier) return null
  const { remaining, pct } = result.nextTier
  return `Add ${remaining} more peptide${remaining === 1 ? '' : 's'} for ${pct}% off`
}
