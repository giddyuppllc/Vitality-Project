import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { computeCartTotal } from '@/lib/pricing'
import { memberDisplay, memberUnitPrice, NON_MEMBER } from '@/lib/member-price'
import { makeUser } from '../helpers'

const PLUS = { isMember: true, discountPct: 10 }

describe('memberUnitPrice — the one member-price rule', () => {
  it('non-members pay the regular price, even when a member price is set', () => {
    expect(memberUnitPrice(9500, 6999, NON_MEMBER)).toBe(9500)
  })
  it('a set member price wins for members', () => {
    expect(memberUnitPrice(9500, 6999, PLUS)).toBe(6999)
  })
  it('no member price → the tier %', () => {
    expect(memberUnitPrice(8800, null, PLUS)).toBe(7920)
  })
  it('a member price at or above regular is ignored (never charge members more)', () => {
    expect(memberUnitPrice(5000, 6000, PLUS)).toBe(4500)
    expect(memberUnitPrice(5000, 5000, PLUS)).toBe(4500)
    expect(memberUnitPrice(5000, 0, PLUS)).toBe(4500)
  })
  it('memberDisplay picks the size a member pays least for', () => {
    // Retatrutide: 10 mg $88 (10% → $79.20), 20 mg $95 with member price $69.99.
    const reta = { price: 8800, variants: [{ price: 8800 }, { price: 9500, memberPrice: 6999 }] }
    expect(memberDisplay(reta, PLUS)).toEqual({ list: 9500, member: 6999 })
    expect(memberDisplay(reta, NON_MEMBER)).toEqual({ list: 8800, member: 8800 })
    expect(memberDisplay({ price: 3600, variants: [{ price: 0 }] }, PLUS)).toBeNull()
  })
})

async function product(tag: string, sizes: Array<{ price: number; memberPrice?: number | null }>) {
  const p = await prisma.product.create({
    data: {
      name: `ZZ ${tag}`,
      slug: `zz-mp-${tag}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      description: 'zz',
      price: sizes[0].price,
      status: 'ACTIVE',
      variants: { create: sizes.map((s, i) => ({ name: `${i + 1}0 mg`, price: s.price, memberPrice: s.memberPrice ?? null })) },
    },
    include: { variants: { orderBy: { price: 'asc' } } },
  })
  return p
}

describe('computeCartTotal — checkout charges the member price', () => {
  it('member pays the set member price; non-member pays regular', async () => {
    const p = await product('reta', [{ price: 9500, memberPrice: 6999 }])
    const member = await makeUser({ tag: 'mp-plus', tier: 'PLUS' })
    const guest = await makeUser({ tag: 'mp-none' })
    const ref = [{ productId: p.id, variantId: p.variants[0].id, quantity: 2 }]
    const m = await computeCartTotal(ref, { userId: member.id })
    expect(m.subtotal).toBe(19000)
    expect(m.member.discountCents).toBe(2 * (9500 - 6999))
    expect(m.total).toBe(2 * 6999 - m.bundle.discountCents)
    const g = await computeCartTotal(ref, { userId: guest.id })
    expect(g.member.discountCents).toBe(0)
    expect(g.total).toBe(19000 - g.bundle.discountCents)
  })

  it('mixed cart: set price on one line, tier % on the other', async () => {
    const a = await product('mixa', [{ price: 9500, memberPrice: 6999 }])
    const b = await product('mixb', [{ price: 5000 }])
    const member = await makeUser({ tag: 'mp-mix', tier: 'PLUS' })
    const r = await computeCartTotal(
      [
        { productId: a.id, variantId: a.variants[0].id, quantity: 1 },
        { productId: b.id, variantId: b.variants[0].id, quantity: 1 },
      ],
      { userId: member.id },
    )
    expect(r.member.discountCents).toBe(9500 - 6999 + 500)
  })

  it('a free-peptide credit takes the priciest unit; member price applies to the rest', async () => {
    const p = await product('credit', [{ price: 9500, memberPrice: 6999 }])
    const member = await makeUser({ tag: 'mp-credit', tier: 'PLUS' })
    await prisma.membership.update({ where: { userId: member.id }, data: { freePeptideCreditsThisPeriod: 1, freePeptidesUsedThisPeriod: 0 } })
    const r = await computeCartTotal([{ productId: p.id, variantId: p.variants[0].id, quantity: 2 }], { userId: member.id })
    expect(r.member.peptideCreditsApplied).toBe(1)
    expect(r.member.creditDiscountCents).toBe(9500)
    expect(r.member.discountCents).toBe(9500 - 6999)
    expect(r.subtotal - r.member.creditDiscountCents - r.member.discountCents).toBe(6999)
  })

  it('without any member price set, discounts are exactly what they were (tier % on the total)', async () => {
    const p = await product('pct', [{ price: 3333 }])
    const member = await makeUser({ tag: 'mp-pct', tier: 'PREMIUM' })
    const r = await computeCartTotal([{ productId: p.id, variantId: p.variants[0].id, quantity: 3 }], { userId: member.id })
    expect(r.member.discountCents).toBe(Math.round(9999 * 0.15))
  })

  it('a lapsed (PAST_DUE) member pays regular', async () => {
    const p = await product('lapsed', [{ price: 9500, memberPrice: 6999 }])
    const member = await makeUser({ tag: 'mp-lapsed', tier: 'PLUS', status: 'PAST_DUE' })
    const r = await computeCartTotal([{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }], { userId: member.id })
    expect(r.member.discountCents).toBe(0)
  })
})
