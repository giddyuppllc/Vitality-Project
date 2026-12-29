import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MembershipTier, Promotion, PromotionItem } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { computeCartTotal } from '@/lib/pricing'
import { getMemberPricing } from '@/lib/membership'
import { shopperUnitPrice } from '@/lib/member-price'
import { resolvePromoPricing, stackSelect } from '@/lib/promotions'
import { getTierBenefits } from '@/lib/tier-benefits'
import { awardPointsForOrder } from '@/lib/loyalty'
import { POST as zellePOST } from '@/app/api/checkout-zelle/route'
import { POST as subscribePOST } from '@/app/api/membership/subscribe/route'
import { GET as tiersGET, PUT as tiersPUT } from '@/app/api/admin/membership/tiers/route'
import { POST as promoPOST } from '@/app/api/admin/membership/promotions/route'
import { PATCH as promoPATCH } from '@/app/api/admin/membership/promotions/[id]/route'
import { POST as grantPOST } from '@/app/api/admin/membership/promotions/[id]/grant/route'
import { POST as reachPOST } from '@/app/api/admin/membership/promotions/reach/route'
import { makeUser, params, req, setSession } from '../helpers'

const ADDRESS = { name: 'ZZ Test', line1: '1 Test St', city: 'Testville', state: 'AZ', zip: '85001', country: 'US' }
const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const DAY = 86400e3

async function sizedProduct(prices: number[], memberPrices: Array<number | null> = []) {
  return prisma.product.create({
    data: {
      name: `ZZ Promo ${uniq()}`,
      slug: `zz-promo-${uniq()}`,
      description: 'zz',
      price: Math.min(...prices),
      status: 'ACTIVE',
      variants: { create: prices.map((price, i) => ({ name: `${(i + 1) * 5} mg`, price, memberPrice: memberPrices[i] ?? null, inventory: 50 })) },
    },
    include: { variants: { orderBy: { price: 'asc' } } },
  })
}

const defaults = { monthlyPriceCents: 15000, permanentDiscountPct: 10, freePeptideCreditsPerPeriod: 1, freeBacAndSyringes: true, freeShipping: true, monthlyCreditCents: 2000, pointsMultiplierPct: 150, supplyPerks: null, active: true }

describe('tier benefits are editable and flow into checkout', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'tiers-admin', role: 'ADMIN' })
  })
  afterAll(async () => {
    await prisma.tierBenefitOverride.deleteMany({})
  })

  it('only admins; GET shows the live values with the defaults', async () => {
    setSession(await makeUser({ tag: 'tiers-cust' }))
    expect((await tiersGET()).status).toBe(401)
    setSession({ ...admin, role: 'ADMIN' })
    const d = await (await tiersGET()).json()
    expect(d.tiers.PLUS.permanentDiscountPct).toBe(10)
    expect(d.defaults.PLUS.permanentDiscountPct).toBe(10)
  })

  it('a new discount % reaches the member price shown AND the amount charged; audited', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const res = await tiersPUT(req('http://x', { method: 'PUT', body: { tier: 'PLUS', ...defaults, permanentDiscountPct: 20, freeShipping: false } }))
    expect(res.status).toBe(200)
    expect(await prisma.auditLog.count({ where: { action: 'membership.tier.update', entityId: 'PLUS' } })).toBeGreaterThan(0)
    const m = await makeUser({ tag: 'tiers-plus', tier: 'PLUS' })
    const p = await sizedProduct([10000])
    const pricing = await getMemberPricing(m.id)
    expect(pricing.discountPct).toBe(20)
    const shown = shopperUnitPrice(10000, null, pricing, { productId: p.id, variantId: p.variants[0].id })
    expect(shown).toBe(8000)
    const cart = await computeCartTotal([{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }], { userId: m.id })
    expect(cart.member.discountCents).toBe(2000)
    expect(cart.freeShipping).toBe(false) // turned off for Plus
    // the Zelle order is charged the same goods total, and shipping is not free
    setSession(m)
    const z = await zellePOST(req('/api/checkout-zelle', { body: { items: [{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }], email: m.email, shippingAddress: ADDRESS, useStoreCredit: false } }))
    expect(z.status).toBe(200)
    const order = await prisma.order.findFirstOrThrow({ where: { userId: m.id }, orderBy: { createdAt: 'desc' } })
    expect(order.subtotal - order.discount).toBe(shown)
  })

  it('a closed tier refuses new signups; a new monthly price is invoiced to new signups', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    await tiersPUT(req('http://x', { method: 'PUT', body: { tier: 'CLUB', ...defaults, monthlyPriceCents: 3100, permanentDiscountPct: 5, freePeptideCreditsPerPeriod: 0, freeBacAndSyringes: false, freeShipping: false, monthlyCreditCents: 500, pointsMultiplierPct: 100 } }))
    const u = await makeUser({ tag: 'tiers-join' })
    setSession(u)
    const r = await subscribePOST(req('/api/membership/subscribe', { body: { tier: 'CLUB' } }))
    expect(r.status).toBe(200)
    expect((await r.json()).total).toBe(3100)
    setSession({ ...admin, role: 'ADMIN' })
    await tiersPUT(req('http://x', { method: 'PUT', body: { tier: 'PREMIUM', ...defaults, monthlyPriceCents: 25000, permanentDiscountPct: 15, freePeptideCreditsPerPeriod: 3, monthlyCreditCents: 5000, pointsMultiplierPct: 200, active: false } }))
    const u2 = await makeUser({ tag: 'tiers-join2' })
    setSession(u2)
    expect((await subscribePOST(req('/api/membership/subscribe', { body: { tier: 'PREMIUM' } }))).status).toBe(409)
    // points multiplier and monthly credit are written to the existing settings
    expect((await getTierBenefits()).CLUB.monthlyCreditCents).toBe(500)
    expect((await prisma.vipTierReward.findUniqueOrThrow({ where: { tier: 'CLUB' } })).monthlyCreditCents).toBe(500)
  })
})

describe('promotions: display == charge', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'promo-admin', role: 'ADMIN' })
  })
  beforeEach(async () => {
    await prisma.promotion.deleteMany({})
    await prisma.tierBenefitOverride.deleteMany({})
  })
  afterAll(async () => {
    await prisma.promotion.deleteMany({})
  })

  const create = async (body: Record<string, unknown>) => {
    setSession({ ...admin, role: 'ADMIN' })
    const res = await promoPOST(
      req('http://x', {
        body: { startsAt: new Date(Date.now() - DAY).toISOString(), endsAt: new Date(Date.now() + DAY).toISOString(), audience: 'MEMBERS', ...body },
      }),
    )
    expect(res.status).toBe(201)
    return (await res.json()).promotion as { id: string }
  }

  async function shownAndCharged(userId: string | null, lines: Array<{ productId: string; variantId: string; list: number; member: number | null; quantity: number }>) {
    const pricing = await getMemberPricing(userId)
    const shown = lines.reduce((s, l) => s + shopperUnitPrice(l.list, l.member, pricing, l) * l.quantity, 0)
    const cart = await computeCartTotal(lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity })), { userId })
    return { shown, charged: cart.subtotal - cart.member.discountCents - cart.promo.discountCents, cart, pricing }
  }

  it('extra % off for a tier, on top of an explicit member price', async () => {
    await create({ name: 'ZZ Plus week', kind: 'PERCENT_OFF', audience: 'TIERS', tiers: ['PLUS'], percentOff: 10 })
    const m = await makeUser({ tag: 'promo-plus', tier: 'PLUS' })
    const p = await sizedProduct([10000, 20000], [9000, null])
    const lines = p.variants.map((v) => ({ productId: p.id, variantId: v.id, list: v.price, member: v.memberPrice, quantity: 3 }))
    const r = await shownAndCharged(m.id, lines)
    // 9000 → 8100 ×3 ; 20000 −10% tier = 18000 → 16200 ×3
    expect(r.shown).toBe(3 * 8100 + 3 * 16200)
    expect(r.charged).toBe(r.shown)
    expect(r.cart.promo.labels).toEqual(['ZZ Plus week'])
    // a Club member is not in the audience
    const c = await makeUser({ tag: 'promo-club', tier: 'CLUB' })
    expect((await shownAndCharged(c.id, lines)).cart.promo.discountCents).toBe(0)
  })

  it('fixed promo price on one size, for everyone including guests; the Zelle order total matches', async () => {
    const p = await sizedProduct([10000, 20000])
    await create({ name: 'ZZ Flash', kind: 'FIXED_PRICE', audience: 'EVERYONE', items: [{ productId: p.id, variantId: p.variants[1].id, priceCents: 14900 }] })
    const guest = await shownAndCharged(null, [{ productId: p.id, variantId: p.variants[1].id, list: 20000, member: null, quantity: 1 }])
    expect(guest.shown).toBe(14900)
    expect(guest.charged).toBe(14900)
    expect(guest.pricing.isMember).toBe(false)
    const u = await makeUser({ tag: 'promo-guest-ish' })
    setSession(u)
    const z = await zellePOST(req('/api/checkout-zelle', { body: { items: [{ productId: p.id, variantId: p.variants[1].id, quantity: 1 }], email: u.email, shippingAddress: ADDRESS, useStoreCredit: false } }))
    expect(z.status).toBe(200)
    const order = await prisma.order.findFirstOrThrow({ where: { userId: u.id }, orderBy: { createdAt: 'desc' } })
    expect(order.subtotal - order.discount).toBe(14900)
  })

  it('an ended, future or switched-off promo changes nothing', async () => {
    const p = await sizedProduct([10000])
    const promo = await create({ name: 'ZZ Off', kind: 'PERCENT_OFF', audience: 'EVERYONE', percentOff: 50 })
    setSession({ ...admin, role: 'ADMIN' })
    const res = await promoPATCH(
      req('http://x', { method: 'PATCH', body: { name: 'ZZ Off', kind: 'PERCENT_OFF', audience: 'EVERYONE', percentOff: 50, active: false, startsAt: new Date(Date.now() - DAY).toISOString(), endsAt: new Date(Date.now() + DAY).toISOString() } }),
      params({ id: promo.id }),
    )
    expect(res.status).toBe(200)
    expect((await computeCartTotal([{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }])).total).toBe(10000)
    await create({ name: 'ZZ Later', kind: 'PERCENT_OFF', audience: 'EVERYONE', percentOff: 50, startsAt: new Date(Date.now() + DAY).toISOString(), endsAt: new Date(Date.now() + 2 * DAY).toISOString() })
    expect((await computeCartTotal([{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }])).total).toBe(10000)
  })

  it('free shipping promo and bonus points', async () => {
    await create({ name: 'ZZ Ship', kind: 'FREE_SHIPPING', audience: 'MEMBERS' })
    await create({ name: 'ZZ 2x', kind: 'BONUS_POINTS', audience: 'MEMBERS', pointsMultiplierPct: 200 })
    const m = await makeUser({ tag: 'promo-club2', tier: 'CLUB' })
    const p = await sizedProduct([10000])
    const cart = await computeCartTotal([{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }], { userId: m.id })
    expect(cart.freeShipping).toBe(true)
    expect(cart.promo.pointsMultiplierPct).toBe(200)
    const order = await prisma.order.create({ data: { orderNumber: `ZZ-${uniq()}`, email: m.email, userId: m.id, subtotal: 10000, total: 10000 } })
    const plain = await awardPointsForOrder({ userId: m.id, orderId: order.id, orderTotal: 10000 })
    // Club earns 5% × 1 = 500 points on $100; doubled by the promo
    expect(plain.pointsEarned).toBe(1000)
  })

  it('preview of who a promo affects', async () => {
    await makeUser({ tag: 'reach-plus', tier: 'PLUS' })
    setSession({ ...admin, role: 'ADMIN' })
    const r = await (await reachPOST(req('http://x', { body: { audience: 'TIERS', tiers: ['PLUS'] } }))).json()
    expect(r.tiers).toEqual(['PLUS'])
    expect(r.members).toBe(r.byTier.PLUS)
    expect(r.members).toBeGreaterThan(0)
  })

  it('one-time grant: preview, then each member once — re-running grants nobody twice', async () => {
    const promo = await create({ name: 'ZZ Gift', kind: 'GRANT', audience: 'TIERS', tiers: ['PREMIUM'], grantPoints: 250, grantCreditCents: 500 })
    const a = await makeUser({ tag: 'grant-a', tier: 'PREMIUM' })
    setSession({ ...admin, role: 'ADMIN' })
    const preview = await (await grantPOST(req('http://x', { body: {} }), params({ id: promo.id }))).json()
    expect(preview.preview).toBe(true)
    expect(preview.count).toBeGreaterThan(0)
    expect(await prisma.loyaltyAccount.findUnique({ where: { userId: a.id } })).toBeNull()
    const first = await (await grantPOST(req('http://x', { body: { apply: true } }), params({ id: promo.id }))).json()
    expect(first.applied).toBe(preview.count)
    const second = await (await grantPOST(req('http://x', { body: { apply: true } }), params({ id: promo.id }))).json()
    expect(second.applied).toBe(0)
    expect(second.duplicates).toBe(preview.count)
    expect((await prisma.loyaltyAccount.findUniqueOrThrow({ where: { userId: a.id } })).points).toBe(250)
    expect((await prisma.storeCredit.findUniqueOrThrow({ where: { userId: a.id } })).balance).toBe(500)
  })
})

describe('promotion stacking rule (pure)', () => {
  const base = (over: Partial<Promotion> & { items?: PromotionItem[] }): Promotion & { items: PromotionItem[] } => ({
    id: uniq(), name: 'p', kind: 'PERCENT_OFF', audience: 'EVERYONE', tiers: [] as MembershipTier[], percentOff: 10, pointsMultiplierPct: null,
    grantPoints: null, grantCreditCents: null, grantPeptideCredits: null, startsAt: new Date(Date.now() - DAY), endsAt: new Date(Date.now() + DAY),
    active: true, priority: 0, stackable: false, bannerText: null, grantedAt: null, createdById: null, createdAt: new Date(), updatedAt: new Date(), items: [], ...over,
  })

  it('highest priority exclusive applies alone; stackables add until an exclusive', () => {
    const a = base({ name: 'A', priority: 5, percentOff: 10 })
    const b = base({ name: 'B', priority: 1, percentOff: 30 })
    expect(stackSelect([a, b]).map((p) => p.name)).toEqual(['A'])
    const s1 = base({ name: 'S1', priority: 9, stackable: true, percentOff: 5 })
    const s2 = base({ name: 'S2', priority: 8, stackable: true, percentOff: 7 })
    expect(resolvePromoPricing([s1, s2, a, b], 'NONE').extraPct).toBe(12)
    expect(resolvePromoPricing([base({ stackable: true, percentOff: 60 }), base({ stackable: true, percentOff: 60 })], 'NONE').extraPct).toBe(90)
  })

  it('lowest fixed price wins; bonus multipliers add their extra part', () => {
    const it1 = { id: 'i1', promotionId: 'x', productId: 'P', variantKey: 'V', priceCents: 5000 }
    const it2 = { id: 'i2', promotionId: 'y', productId: 'P', variantKey: 'V', priceCents: 4500 }
    const r = resolvePromoPricing(
      [base({ kind: 'FIXED_PRICE', stackable: true, items: [it1] }), base({ kind: 'FIXED_PRICE', stackable: true, items: [it2] }), base({ kind: 'BONUS_POINTS', stackable: true, pointsMultiplierPct: 200 }), base({ kind: 'BONUS_POINTS', stackable: true, pointsMultiplierPct: 150 })],
      'PLUS',
    )
    expect(r.fixed['P:V']).toBe(4500)
    expect(r.pointsMultiplierPct).toBe(250)
  })

  it('audience: MEMBERS excludes guests; TIERS only its tiers', () => {
    expect(resolvePromoPricing([base({ audience: 'MEMBERS' })], 'NONE').extraPct).toBe(0)
    expect(resolvePromoPricing([base({ audience: 'TIERS', tiers: ['PLUS'] })], 'CLUB').extraPct).toBe(0)
    expect(resolvePromoPricing([base({ audience: 'TIERS', tiers: ['PLUS'] })], 'PLUS').extraPct).toBe(10)
  })
})
