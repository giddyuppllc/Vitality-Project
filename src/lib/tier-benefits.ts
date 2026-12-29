import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { cached, invalidateTags, registerWarmer } from '@/lib/data-cache'
import { purgeEdgeHtml } from '@/lib/cloudflare-purge'
import {
  PAID_TIERS,
  TIER_BENEFITS,
  DEFAULT_TIER_PERKS,
  perksFromText,
  tierLabelProblem,
  type PaidTier,
  type TierBenefit,
  type TierBenefitsMap,
  type TierLabels,
} from '@/lib/membership-tiers'
import { getEarningRules, setEarningRules, tierMultiplierPct } from '@/lib/vip/earning'

/**
 * The LIVE membership tier benefits — THE function every caller uses
 * (checkout pricing, member prices, free shipping, peptide credits, the
 * membership page claims, .vip perks, billing amounts for new signups).
 *
 *   TIER_BENEFITS (lib/membership-tiers.ts)  the default starting point
 *   tier_benefit_overrides                   admin edits; null = default
 *   vip_tier_rewards                         monthly store credit (existing)
 *   site_settings vip.points.mult*           points multiplier (existing)
 *
 * Same for every visitor, so it is kept in the shared data cache under the
 * `tier-benefits` tag; every save (saveTierBenefits, the .vip rewards and
 * earning editors) invalidates it at once. A billing amount is locked on each
 * membership row (Membership.monthlyPriceCents) when it is created, so a
 * price change applies to new signups and tier changes, not to members who
 * already pay.
 */
export const TIER_BENEFITS_TAG = 'tier-benefits'
const TTL_MS = 5 * 60_000
/** Served while a background reload runs after the TTL (saves invalidate at once). */
const STALE_MS = 24 * 60 * 60_000

export function getTierBenefits(): Promise<TierBenefitsMap> {
  return cached('tier-benefits:all', [TIER_BENEFITS_TAG], TTL_MS, loadTierBenefits, { staleMs: STALE_MS })
}

registerWarmer(TIER_BENEFITS_TAG, 'tier-benefits', () => getTierBenefits())

export async function getTierBenefit(tier: MembershipTier): Promise<TierBenefit> {
  return (await getTierBenefits())[tier]
}

/**
 * The live tier display names (admin-editable, TIER_BENEFITS labels by
 * default), from the same cached data as getTierBenefits().
 */
export async function getTierLabels(): Promise<TierLabels> {
  const t = await getTierBenefits()
  return { NONE: t.NONE.label, CLUB: t.CLUB.label, PLUS: t.PLUS.label, PREMIUM: t.PREMIUM.label }
}

export function invalidateTierBenefits(): void {
  invalidateTags(TIER_BENEFITS_TAG)
  // Tier names and prices are in page HTML (membership page, .vip landing).
  purgeEdgeHtml('tier-benefits')
}

async function loadTierBenefits(): Promise<TierBenefitsMap> {
  // Loaded lazily: lib/vip/rewards pulls in the mailer, which imports
  // lib/membership, which imports this module.
  const { getTierRewardSettings } = await import('@/lib/vip/rewards')
  const [overrides, credits, rules] = await Promise.all([
    prisma.tierBenefitOverride.findMany(),
    getTierRewardSettings(),
    getEarningRules(),
  ])
  const byTier = new Map(overrides.map((o) => [o.tier, o]))
  const out = {} as TierBenefitsMap
  for (const tier of ['NONE', ...PAID_TIERS] as const) {
    const d = TIER_BENEFITS[tier]
    const o = tier === 'NONE' ? undefined : byTier.get(tier)
    out[tier] = {
      tier,
      label: o?.label ?? d.label,
      tagline: o?.tagline ?? d.tagline,
      monthlyPriceCents: o?.monthlyPriceCents ?? d.monthlyPriceCents,
      permanentDiscountPct: o?.permanentDiscountPct ?? d.permanentDiscountPct,
      freePeptideCreditsPerPeriod: o?.freePeptideCreditsPerPeriod ?? d.freePeptideCreditsPerPeriod,
      freeBacAndSyringes: o?.freeBacAndSyringes ?? d.freeBacAndSyringes,
      freeShipping: o?.freeShipping ?? d.freeShipping,
      monthlyCreditCents: tier === 'NONE' ? 0 : credits[tier],
      pointsMultiplierPct: tier === 'NONE' ? 0 : tierMultiplierPct(tier, rules),
      supplyPerks: o?.supplyPerks ?? null,
      perks: perksFromText(tier, o?.perks),
      active: tier === 'NONE' ? false : (o?.active ?? true),
    }
  }
  return out
}

export interface TierBenefitInput {
  /** Display name; undefined = keep the current one. */
  label?: string
  /** Tagline; undefined = keep the current one, null/'' = none. */
  tagline?: string | null
  monthlyPriceCents: number
  permanentDiscountPct: number
  freePeptideCreditsPerPeriod: number
  freeBacAndSyringes: boolean
  freeShipping: boolean
  monthlyCreditCents: number
  pointsMultiplierPct: number
  supplyPerks: string | null
  /** Membership-page perks; undefined = keep the current list, the default list = reset. */
  perks?: string[]
  active: boolean
}

const MULT_KEY: Record<PaidTier, 'vip.points.multClub' | 'vip.points.multPlus' | 'vip.points.multPremium'> = {
  CLUB: 'vip.points.multClub',
  PLUS: 'vip.points.multPlus',
  PREMIUM: 'vip.points.multPremium',
}

/** The perks list as stored: one per line, or null when it is the default list. */
function perksText(tier: PaidTier, perks: string[]): string | null {
  const clean = perks.map((p) => p.trim()).filter(Boolean)
  if (clean.length === 0) return null
  return JSON.stringify(clean) === JSON.stringify(DEFAULT_TIER_PERKS[tier]) ? null : clean.join('\n')
}

/** A tier name that is empty, too long or already used by another tier. */
export class TierLabelError extends Error {}

/**
 * Save one tier. A value equal to the TIER_BENEFITS default is stored as null
 * (= follow the default), so "reset" is just saving the defaults. The display
 * name must be 1–40 characters and unique across tiers (TierLabelError).
 */
export async function saveTierBenefits(tier: PaidTier, input: TierBenefitInput, adminId: string | null): Promise<TierBenefit> {
  const d = TIER_BENEFITS[tier]
  const keep = <T,>(v: T, def: T) => (v === def ? null : v)
  const live = await loadTierBenefits()
  const label = (input.label ?? live[tier].label).trim()
  const tagline = (input.tagline === undefined ? live[tier].tagline : input.tagline ?? '').trim()
  const problem = tierLabelProblem({ CLUB: live.CLUB.label, PLUS: live.PLUS.label, PREMIUM: live.PREMIUM.label, [tier]: label })
  if (problem) throw new TierLabelError(problem)
  const data = {
    label: keep(label, d.label as string),
    tagline: keep(tagline, d.tagline as string),
    monthlyPriceCents: keep(input.monthlyPriceCents, d.monthlyPriceCents),
    permanentDiscountPct: keep(input.permanentDiscountPct, d.permanentDiscountPct),
    freePeptideCreditsPerPeriod: keep(input.freePeptideCreditsPerPeriod, d.freePeptideCreditsPerPeriod),
    freeBacAndSyringes: keep<boolean>(input.freeBacAndSyringes, d.freeBacAndSyringes),
    freeShipping: keep<boolean>(input.freeShipping, d.freeShipping),
    supplyPerks: input.supplyPerks?.trim() || null,
    ...(input.perks === undefined ? {} : { perks: perksText(tier, input.perks) }),
    active: input.active,
    updatedById: adminId,
  }
  await prisma.$transaction([
    prisma.tierBenefitOverride.upsert({ where: { tier }, update: data, create: { tier, ...data } }),
    prisma.vipTierReward.upsert({
      where: { tier },
      update: { monthlyCreditCents: input.monthlyCreditCents, updatedById: adminId },
      create: { tier, monthlyCreditCents: input.monthlyCreditCents, updatedById: adminId },
    }),
  ])
  await setEarningRules({ [MULT_KEY[tier]]: input.pointsMultiplierPct })
  invalidateTierBenefits()
  return (await loadTierBenefits())[tier]
}
