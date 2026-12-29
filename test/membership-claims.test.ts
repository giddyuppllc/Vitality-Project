import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_TIER_PERKS, FREE_SHIPPING_TIERS, MAX_MEMBER_DISCOUNT_PCT, TIER_BENEFITS, membershipClaims, type TierBenefitsMap } from '@/lib/membership-tiers'
import { buildPlans, buildTerms } from '@/app/(store)/membership/membership-client'

// The membership page promised "up to 25%" and free shipping on every tier
// while checkout gave 15% at most and charged The Club for shipping. Since
// tiers became editable (/admin/membership), every figure is built from the
// LIVE values (getTierBenefits) passed in by page.tsx.

const live = (over: Partial<Record<'CLUB' | 'PLUS' | 'PREMIUM', Partial<TierBenefitsMap['CLUB']>>> = {}): TierBenefitsMap => {
  const out = {} as TierBenefitsMap
  for (const t of ['NONE', 'CLUB', 'PLUS', 'PREMIUM'] as const) {
    out[t] = { ...TIER_BENEFITS[t], tier: t, monthlyCreditCents: 0, pointsMultiplierPct: 100, supplyPerks: null, perks: DEFAULT_TIER_PERKS[t], active: t !== 'NONE', ...(t === 'NONE' ? {} : over[t]) }
  }
  return out
}

describe('membership page claims come from the tiers checkout uses', () => {
  const page = readFileSync('src/app/(store)/membership/membership-client.tsx', 'utf8')

  it('derives the default claims from TIER_BENEFITS', () => {
    const tiers = Object.values(TIER_BENEFITS)
    expect(tiers.some((t) => t.permanentDiscountPct === MAX_MEMBER_DISCOUNT_PCT)).toBe(true)
    for (const t of tiers) expect(FREE_SHIPPING_TIERS.split(' and ').includes(t.label)).toBe(t.freeShipping)
    expect(membershipClaims(live())).toEqual({ maxDiscountPct: MAX_MEMBER_DISCOUNT_PCT, freeShippingTiers: FREE_SHIPPING_TIERS })
  })

  it('has no hand-typed figures: up-to %, prices, per-tier discounts', () => {
    expect(page).not.toMatch(/up to \d+\s*%/i)
    expect(page).toContain('Up to {claims.maxDiscountPct}% off')
    expect(page).not.toMatch(/price: '\$\d+'/)
    expect(page).not.toMatch(/Club 5%|Plus 10%|Premium 15%/)
  })

  it('at the defaults the page reads exactly as before', () => {
    const plans = buildPlans(live())
    expect(plans.map((p) => p.price)).toEqual(['$25', '$150', '$250'])
    expect(plans[0].features[0]).toBe('5% permanent discount on every order')
    expect(plans[1].features).toContain('1 free peptide coupon every month')
    expect(plans[2].features).toContain('3 free peptides every month')
    const terms = buildTerms(live())
    expect(terms.discounts).toBe('Club 5%, Plus 10%, Premium 15%')
    expect(terms.credits).toBe('Plus includes 1 free peptide credit per paid cycle; Premium includes 3')
    expect(terms.shipping).toBe('Plus and Premium')
    expect(terms.bottom).toBe('Discounts on every order. Free bac water + syringes on Plus. 1–3 free peptides each cycle on Plus / Premium. Cancel anytime.')
  })

  it('follows an admin edit, and hides a tier closed to signups', () => {
    const tiers = live({ PREMIUM: { permanentDiscountPct: 20, monthlyPriceCents: 27500 }, CLUB: { active: false, freeShipping: true } })
    const plans = buildPlans(tiers)
    expect(plans.map((p) => p.tier)).toEqual(['PLUS', 'PREMIUM'])
    expect(plans[1].price).toBe('$275')
    expect(plans[1].features).toContain('20% permanent discount')
    expect(membershipClaims(tiers)).toEqual({ maxDiscountPct: 20, freeShippingTiers: 'Plus and Premium Stacks' })
  })
})
