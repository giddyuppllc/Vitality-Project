import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FREE_SHIPPING_TIERS, MAX_MEMBER_DISCOUNT_PCT, TIER_BENEFITS } from '@/lib/membership-tiers'

// The membership page promised "up to 25%" and free shipping on every tier
// while checkout gave 15% at most and charged The Club for shipping.
describe('membership page claims come from the tiers checkout uses', () => {
  const page = readFileSync('src/app/(store)/membership/page.tsx', 'utf8')

  it('derives the claims from TIER_BENEFITS', () => {
    const tiers = Object.values(TIER_BENEFITS)
    expect(tiers.some((t) => t.permanentDiscountPct === MAX_MEMBER_DISCOUNT_PCT)).toBe(true)
    expect(tiers.every((t) => t.permanentDiscountPct <= MAX_MEMBER_DISCOUNT_PCT)).toBe(true)
    for (const t of tiers) expect(FREE_SHIPPING_TIERS.split(' and ').includes(t.label)).toBe(t.freeShipping)
  })

  it('has no hand-typed "up to N%" figure', () => {
    expect(page).not.toMatch(/up to \d+\s*%/i)
    expect(page).toContain('Up to {MAX_MEMBER_DISCOUNT_PCT}% off')
  })
})
