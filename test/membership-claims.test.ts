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
    expect(page).not.toMatch(/\d+% off|% permanent discount|bacteriostatic|BAC water/i)
    expect(page).not.toMatch(/price: '\$\d+'/)
    expect(page).not.toMatch(/Club 5%|Plus 10%|Premium 15%/)
  })

  it('at the defaults the page reads exactly as before', () => {
    const plans = buildPlans(live())
    expect(plans.map((p) => p.price)).toEqual(['$25', '$150', '$250'])
    expect(plans[0].features[0]).toBe('Vital tier pricing with participating partners')
    expect(plans[0].features).toContain('Member-exclusive supplies and promos')
    expect(plans[1].features).toContain('1 free product voucher every month')
    expect(plans[2].features).toContain('3 free product vouchers every month, some restrictions apply')
    // supplies are shown once (lowest tier), and never named on the tier cards
    expect(plans.flatMap((p) => p.features).filter((f) => f === 'Member-exclusive supplies and promos')).toHaveLength(1)
    expect(plans.flatMap((p) => p.features).join(' ')).not.toMatch(/BAC|bacteriostatic|% (permanent )?discount|% off/i)
    const terms = buildTerms(live())
    expect(terms.credits).toBe('Vital Plus includes 1 free product voucher per paid cycle; Vital Elite includes 3')
    expect(terms.shipping).toBe('Vital Plus and Vital Elite')
    expect(terms.bottom).toBe('Tier pricing on every order. Member-exclusive supplies from Vital up. Free product vouchers every month on Vital Plus and Vital Elite. Cancel anytime.')
  })

  it('follows an admin edit, and hides a tier closed to signups', () => {
    const tiers = live({ PREMIUM: { permanentDiscountPct: 20, monthlyPriceCents: 27500 }, CLUB: { active: false, freeShipping: true } })
    const plans = buildPlans(tiers)
    expect(plans.map((p) => p.tier)).toEqual(['PLUS', 'PREMIUM'])
    expect(plans[1].price).toBe('$275')
    expect(membershipClaims(tiers)).toEqual({ maxDiscountPct: 20, freeShippingTiers: 'Vital Plus and Vital Elite' })
  })
})
