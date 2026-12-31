import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { computeCartTotal } from '@/lib/pricing'
import { priceStackSets, previewSetPrice, type StackDeal } from '@/lib/stack-pricing'
import { calculateBundleDiscount, DEFAULT_VOLUME_CONFIG } from '@/lib/bundle-discount'
import { availableStacks } from '@/lib/stack-availability'
import { ensureStacksBootstrapped, getAllStacks, resetStacksBootstrapForTests } from '@/lib/stacks'
import { LEGACY_STACKS } from '@/lib/stack-defaults'
import { previewDiscountCode, scopedBase } from '@/lib/checkout-discount'
import { liveBanner } from '@/lib/promotions'
import { DEFAULT_TIER_PERKS } from '@/lib/membership-tiers'
import { getTierBenefits } from '@/lib/tier-benefits'
import { renewalAmount } from '@/lib/admin/member-price-change'
import { buildPlans } from '@/app/(store)/membership/membership-client'
import { GET as stacksGET, POST as stacksPOST } from '@/app/api/admin/stacks/route'
import { PATCH as stackPATCH, DELETE as stackDELETE } from '@/app/api/admin/stacks/[id]/route'
import { PUT as volumePUT } from '@/app/api/admin/stacks/volume-tiers/route'
import { POST as zellePOST } from '@/app/api/checkout-zelle/route'
import { POST as discountPOST } from '@/app/api/admin/discounts/route'
import { PUT as tiersPUT, POST as tiersReachPOST } from '@/app/api/admin/membership/tiers/route'
import { POST as promoPOST } from '@/app/api/admin/membership/promotions/route'
import { GET as exportsGET } from '@/app/api/admin/exports/route'
import { GET as monthlyGET } from '@/app/api/cron/membership-monthly/route'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const ADDRESS = { name: 'ZZ Test', line1: '1 Test St', city: 'Testville', state: 'AZ', zip: '85001', country: 'US' }
const DAY = 86400e3

let qualifyingCategoryId = ''
async function product(prices: number[], opts: { categoryId?: string | null; status?: 'ACTIVE' | 'DRAFT'; memberPrices?: Array<number | null> } = {}) {
  return prisma.product.create({
    data: {
      name: `ZZ Merch ${uniq()}`,
      slug: `zz-merch-${uniq()}`,
      description: 'zz',
      price: Math.min(...prices),
      status: opts.status ?? 'ACTIVE',
      categoryId: opts.categoryId === undefined ? qualifyingCategoryId : opts.categoryId,
      variants: { create: prices.map((price, i) => ({ name: `${(i + 1) * 10} mg`, price, memberPrice: opts.memberPrices?.[i] ?? null, inventory: 50 })) },
    },
    include: { variants: { orderBy: { price: 'asc' } } },
  })
}

const stackBody = (over: Record<string, unknown> = {}) => ({
  name: `ZZ Stack ${uniq()}`,
  slug: `zz-stack-${uniq()}`,
  shortDesc: 'zz',
  description: 'zz',
  pricing: 'VOLUME',
  active: true,
  sortOrder: 0,
  components: [],
  ...over,
})

let admin: { id: string; email: string }
const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

beforeAll(async () => {
  admin = await makeUser({ tag: 'merch-admin', role: 'ADMIN' })
  const cat = await prisma.category.upsert({
    where: { slug: 'repair-recovery' },
    update: {},
    create: { slug: 'repair-recovery', name: 'Repair & Recovery' },
  })
  qualifyingCategoryId = cat.id
})

afterAll(async () => {
  // Keep the shared throwaway DB's public catalogue as other files expect it.
  await prisma.product.updateMany({ where: { name: { startsWith: 'ZZ Merch ' } }, data: { status: 'ARCHIVED' } })
  await prisma.siteSetting.deleteMany({ where: { key: 'pricing.volumeTiers' } })
  await prisma.stack.deleteMany({ where: { slug: { startsWith: 'zz-' } } })
  await prisma.tierBenefitOverride.deleteMany({})
})

describe('stack & bundle set pricing (pure)', () => {
  const lines = [
    { productId: 'a', variantId: 'a1', paidUnits: 2, payUnitCents: 5000 },
    { productId: 'b', variantId: 'b1', paidUnits: 1, payUnitCents: 3000 },
    { productId: 'b', variantId: 'b2', paidUnits: 1, payUnitCents: 4000 },
  ]
  const pct: StackDeal = {
    id: 's1', slug: 's1', name: 'Pct', pricing: 'PERCENT', discountPct: 10, setPriceCents: null,
    components: [{ productId: 'a', variantId: null, lockSize: false, quantity: 1 }, { productId: 'b', variantId: null, lockSize: false, quantity: 1 }],
  }

  it('PERCENT: one set per complete combination, dearest units first, consumed reported', () => {
    const r = priceStackSets(lines, [pct])
    expect(r.applied).toEqual([{ stackId: 's1', slug: 's1', name: 'Pct', sets: 2, discountCents: Math.round(9000 * 0.1) + Math.round(8000 * 0.1) }])
    expect(r.consumed).toEqual([2, 1, 1])
  })

  it('FIXED: needs the locked sizes, never charges more than the shopper already pays', () => {
    const fixed: StackDeal = {
      id: 's2', slug: 's2', name: 'Bundle', pricing: 'FIXED', discountPct: null, setPriceCents: 7000,
      components: [{ productId: 'a', variantId: 'a1', lockSize: true, quantity: 1 }, { productId: 'b', variantId: 'b2', lockSize: true, quantity: 1 }],
    }
    const r = priceStackSets(lines, [fixed])
    expect(r.applied[0]).toMatchObject({ sets: 1, discountCents: 9000 - 7000 })
    expect(r.consumed).toEqual([1, 0, 1])
    // Member pricing already below the set price: nothing taken, units left for the volume tiers.
    const cheap = priceStackSets([{ ...lines[0], payUnitCents: 3000 }, { ...lines[2], payUnitCents: 3000 }], [fixed])
    expect(cheap.discountCents).toBe(0)
    expect(cheap.consumed).toEqual([0, 0])
    // A FIXED deal without locked sizes is not priced.
    expect(priceStackSets(lines, [{ ...fixed, components: fixed.components.map((c) => ({ ...c, lockSize: false })) }]).discountCents).toBe(0)
  })

  it('units per set, incomplete sets and paid units only', () => {
    const two: StackDeal = { ...pct, components: [{ productId: 'a', variantId: null, lockSize: false, quantity: 2 }, { productId: 'b', variantId: null, lockSize: false, quantity: 1 }] }
    expect(priceStackSets(lines, [two]).applied[0].sets).toBe(1)
    expect(priceStackSets([{ ...lines[0], paidUnits: 1 }, lines[1]], [two]).applied).toEqual([])
    expect(priceStackSets([{ ...lines[0], paidUnits: 0 }, lines[1]], [pct]).discountCents).toBe(0)
  })

  it('previewSetPrice matches the engine for one set', () => {
    expect(previewSetPrice({ pricing: 'PERCENT', discountPct: 10, setPriceCents: null }, 9000)).toEqual({ payCents: 8100, offCents: 900 })
    expect(previewSetPrice({ pricing: 'FIXED', discountPct: null, setPriceCents: 7000 }, 9000)).toEqual({ payCents: 7000, offCents: 2000 })
    expect(previewSetPrice({ pricing: 'VOLUME', discountPct: null, setPriceCents: null }, 9000)).toEqual({ payCents: 9000, offCents: 0 })
  })

  it('volume tiers: the built-in table is 3+ items for 25% (retail only); a custom table and category list apply', () => {
    const items = [{ productId: 'x', categorySlug: 'repair-recovery', price: 1000, quantity: 3 }]
    expect(calculateBundleDiscount(items).discountPct).toBe(25)
    expect(calculateBundleDiscount(items, { config: DEFAULT_VOLUME_CONFIG }).discountCents).toBe(750)
    expect(calculateBundleDiscount([{ ...items[0], quantity: 2 }]).discountPct).toBe(0)
    expect(calculateBundleDiscount([{ ...items[0], categorySlug: 'growth-performance' }]).discountPct).toBe(25)
    expect(DEFAULT_VOLUME_CONFIG.membersToo).toBe(false)
    const custom = { tiers: [{ atLeast: 2, pct: 8 }], qualifyingCategorySlugs: ['growth-performance'], membersToo: false }
    expect(calculateBundleDiscount([{ ...items[0], categorySlug: 'growth-performance' }], { config: custom }).discountPct).toBe(8)
    expect(calculateBundleDiscount(items, { config: { tiers: [], qualifyingCategorySlugs: [], membersToo: false } }).discountCents).toBe(0)
  })
})

describe('admin: stacks & bundles', () => {
  it('only admins', async () => {
    setSession(await makeUser({ tag: 'merch-cust' }))
    expect((await stacksGET()).status).toBe(401)
    expect((await stacksPOST(req('http://x', { body: stackBody() }))).status).toBe(401)
    expect((await volumePUT(req('http://x', { method: 'PUT', body: DEFAULT_VOLUME_CONFIG }))).status).toBe(401)
  })

  it('validates: two products, FIXED needs locked sizes and a saving', async () => {
    asAdmin()
    const a = await product([4000])
    const b = await product([3000])
    const one = await stacksPOST(req('http://x', { body: stackBody({ components: [{ productId: a.id }] }) }))
    expect(one.status).toBe(400)
    const unlocked = await stacksPOST(req('http://x', { body: stackBody({ pricing: 'FIXED', setPriceCents: 5000, components: [{ productId: a.id, variantId: a.variants[0].id }, { productId: b.id, variantId: b.variants[0].id }] }) }))
    expect(unlocked.status).toBe(400)
    expect((await unlocked.json()).error).toMatch(/lock the size/)
    const noSaving = await stacksPOST(req('http://x', { body: stackBody({ pricing: 'FIXED', setPriceCents: 7000, components: [{ productId: a.id, variantId: a.variants[0].id, lockSize: true }, { productId: b.id, variantId: b.variants[0].id, lockSize: true }] }) }))
    expect(noSaving.status).toBe(400)
    const wrongSize = await stacksPOST(req('http://x', { body: stackBody({ components: [{ productId: a.id, variantId: b.variants[0].id }, { productId: b.id }] }) }))
    expect(wrongSize.status).toBe(400)
  })

  it('a PERCENT stack: cart, checkout and the order charge the same; set units leave the volume tiers; audited', async () => {
    asAdmin()
    const a = await product([5000, 9000])
    const b = await product([3000])
    const res = await stacksPOST(req('http://x', { body: stackBody({ pricing: 'PERCENT', discountPct: 20, components: [{ productId: a.id, variantId: a.variants[0].id }, { productId: b.id }] }) }))
    expect(res.status).toBe(201)
    const { stack } = await res.json()
    expect(await prisma.auditLog.count({ where: { action: 'stack.create', entityId: stack.id } })).toBe(1)

    const items = [{ productId: a.id, variantId: a.variants[1].id, quantity: 1 }, { productId: b.id, variantId: b.variants[0].id, quantity: 1 }]
    const priced = await computeCartTotal(items)
    expect(priced.stacks.applied).toEqual([expect.objectContaining({ stackId: stack.id, sets: 1, discountCents: Math.round(12000 * 0.2) })])
    expect(priced.bundle.qualifyingCount).toBe(0) // both units are in the set
    expect(priced.total).toBe(12000 - 2400)

    const buyer = await makeUser({ tag: 'merch-buyer' })
    setSession(buyer)
    const z = await zellePOST(req('/api/checkout-zelle', { body: { items, email: buyer.email, shippingAddress: ADDRESS, useStoreCredit: false } }))
    expect(z.status).toBe(200)
    const order = await prisma.order.findFirstOrThrow({ where: { userId: buyer.id }, orderBy: { createdAt: 'desc' }, include: { items: true } })
    expect(order.subtotal - order.discount).toBe(priced.total)
    expect(order.items).toHaveLength(2) // components stay separate lines (fulfilment + stock as usual)

    // A third peptide outside the set still counts toward the volume tiers on its own.
    const c = await product([2000])
    const more = await computeCartTotal([...items, { productId: c.id, variantId: c.variants[0].id, quantity: 1 }])
    expect(more.bundle.qualifyingCount).toBe(1)
    expect(more.stacks.discountCents).toBe(2400)
  })

  it('a FIXED bundle prices the set; members pay the lower of member pricing and the bundle', async () => {
    asAdmin()
    const a = await product([6000], { memberPrices: [3000] })
    const b = await product([4000], { memberPrices: [2000] })
    const res = await stacksPOST(req('http://x', { body: stackBody({ pricing: 'FIXED', setPriceCents: 8000, components: [{ productId: a.id, variantId: a.variants[0].id, lockSize: true }, { productId: b.id, variantId: b.variants[0].id, lockSize: true }] }) }))
    expect(res.status).toBe(201)
    const items = [{ productId: a.id, variantId: a.variants[0].id, quantity: 2 }, { productId: b.id, variantId: b.variants[0].id, quantity: 2 }]
    const guest = await computeCartTotal(items)
    expect(guest.stacks.applied[0]).toMatchObject({ sets: 2, discountCents: 2 * (10000 - 8000) })
    expect(guest.total).toBe(16000)
    const member = await makeUser({ tag: 'merch-member', tier: 'PLUS' })
    const m = await computeCartTotal(items, { userId: member.id })
    expect(m.stacks.discountCents).toBe(0) // member prices (5000 a set) already beat 8000
    expect(m.total).toBeLessThanOrEqual(10000)
  })

  it('admin sees why a stack is hidden; the store hides it; stale edits refused; delete audited', async () => {
    asAdmin()
    const a = await product([5000])
    const off = await product([3000], { status: 'DRAFT' })
    const res = await stacksPOST(req('http://x', { body: stackBody({ components: [{ productId: a.id }, { productId: off.id }] }) }))
    const { stack } = await res.json()
    const list = await (await stacksGET()).json()
    const row = list.stacks.find((s: { id: string }) => s.id === stack.id)
    expect(row.hiddenReason).toMatch(/only 1 of 2/)
    expect((await availableStacks()).some((s) => s.stack.id === stack.id)).toBe(false)

    await prisma.product.update({ where: { id: off.id }, data: { status: 'ACTIVE' } })
    expect((await availableStacks()).some((s) => s.stack.id === stack.id)).toBe(true)

    const body = stackBody({ ...stack, slug: stack.slug, name: 'ZZ renamed', components: [{ productId: a.id }, { productId: off.id }] })
    const stale = await stackPATCH(req('http://x', { method: 'PATCH', body: { ...body, expectedUpdatedAt: new Date(0).toISOString() } }), params({ id: stack.id }))
    expect(stale.status).toBe(409)
    const ok = await stackPATCH(req('http://x', { method: 'PATCH', body: { ...body, expectedUpdatedAt: stack.updatedAt } }), params({ id: stack.id }))
    expect(ok.status).toBe(200)
    const upd = await prisma.auditLog.findFirstOrThrow({ where: { action: 'stack.update', entityId: stack.id } })
    expect(JSON.parse(String(upd.metadata)).changes.name).toEqual({ from: stack.name, to: 'ZZ renamed' })
    expect((await stackDELETE(req('http://x', { method: 'DELETE' }), params({ id: stack.id }))).status).toBe(200)
    expect(await prisma.auditLog.count({ where: { action: 'stack.delete', entityId: stack.id } })).toBe(1)
  })

  it('volume tiers are editable, validated, audited and charged', async () => {
    asAdmin()
    const bad = await volumePUT(req('http://x', { method: 'PUT', body: { tiers: [{ atLeast: 2, pct: 10 }, { atLeast: 3, pct: 5 }], qualifyingCategorySlugs: ['repair-recovery'] } }))
    expect(bad.status).toBe(400)
    const ok = await volumePUT(req('http://x', { method: 'PUT', body: { tiers: [{ atLeast: 2, pct: 12 }], qualifyingCategorySlugs: ['repair-recovery'] } }))
    expect(ok.status).toBe(200)
    expect(await prisma.auditLog.count({ where: { action: 'pricing.volume-tiers.update', userId: admin.id } })).toBeGreaterThan(0)
    const a = await product([5000])
    const b = await product([5000])
    const priced = await computeCartTotal([{ productId: a.id, variantId: a.variants[0].id, quantity: 1 }, { productId: b.id, variantId: b.variants[0].id, quantity: 1 }])
    expect(priced.bundle.discountPct).toBe(12)
    await volumePUT(req('http://x', { method: 'PUT', body: DEFAULT_VOLUME_CONFIG }))
  })

  it('the original five stacks are copied in once and never resurrected', async () => {
    await prisma.siteSetting.deleteMany({ where: { key: 'stacks.bootstrapped' } })
    await prisma.stack.deleteMany({ where: { slug: { in: LEGACY_STACKS.map((s) => s.slug) } } })
    resetStacksBootstrapForTests()
    await ensureStacksBootstrapped()
    const slugs = (await getAllStacks()).map((s) => s.slug)
    for (const s of LEGACY_STACKS) expect(slugs).toContain(s.slug)
    await prisma.stack.delete({ where: { slug: 'recovery' } })
    resetStacksBootstrapForTests()
    await ensureStacksBootstrapped()
    expect((await getAllStacks()).map((s) => s.slug)).not.toContain('recovery')
  })
})

describe('discount codes: start date, membership tiers, scoped amount', () => {
  it('a code that has not started is refused with a reason', async () => {
    asAdmin()
    const code = `ZZSTART${uniq()}`.toUpperCase().slice(0, 20)
    const future = new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10)
    expect((await discountPOST(req('http://x', { body: { code, type: 'PERCENTAGE', value: 10, startsAt: future, active: true } }))).status).toBe(201)
    const p = await product([5000])
    const r = await previewDiscountCode(code, { userId: null, items: [{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }] })
    expect(r).toMatchObject({ status: 'invalid', reason: 'This code is not active yet' })
    const bad = await discountPOST(req('http://x', { body: { code: `${code}X`, type: 'PERCENTAGE', value: 10, startsAt: future, expiresAt: new Date().toISOString().slice(0, 10), active: true } }))
    expect(bad.status).toBe(400)
  })

  it('a code limited to membership tiers', async () => {
    asAdmin()
    const code = `ZZTIER${uniq()}`.toUpperCase().slice(0, 20)
    await discountPOST(req('http://x', { body: { code, type: 'PERCENTAGE', value: 10, active: true, rule: { membershipTiers: ['PREMIUM'] } } }))
    const p = await product([5000])
    const items = [{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }]
    const plus = await makeUser({ tag: 'merch-plus', tier: 'PLUS' })
    const prem = await makeUser({ tag: 'merch-prem', tier: 'PREMIUM' })
    expect((await previewDiscountCode(code, { userId: plus.id, items })).status).toBe('invalid')
    expect((await previewDiscountCode(code, { userId: prem.id, items })).status).toBe('applied')
  })

  it('a product-limited code comes off that product only', async () => {
    asAdmin()
    const a = await product([6000])
    const b = await product([4000], { categoryId: null })
    const code = `ZZSCOPE${uniq()}`.toUpperCase().slice(0, 20)
    await discountPOST(req('http://x', { body: { code, type: 'PERCENTAGE', value: 50, active: true, rule: { productIds: [a.id] } } }))
    const r = await previewDiscountCode(code, { userId: null, items: [{ productId: a.id, variantId: a.variants[0].id, quantity: 1 }, { productId: b.id, variantId: b.variants[0].id, quantity: 1 }] })
    expect(r).toMatchObject({ status: 'applied', amountCents: 3000 })
    expect(scopedBase(9000, [{ productId: 'x', lineTotal: 6000 }, { productId: 'y', lineTotal: 4000 }], new Map(), ['x'], [])).toBe(5400)
  })
})

describe('membership tiers: perks and price changes for existing members', () => {
  it('perks are editable and shown on the membership page; the default list is stored as default', async () => {
    asAdmin()
    const t = (await getTierBenefits()).CLUB
    const base = { tier: 'CLUB', monthlyPriceCents: t.monthlyPriceCents, permanentDiscountPct: t.permanentDiscountPct, freePeptideCreditsPerPeriod: t.freePeptideCreditsPerPeriod, freeBacAndSyringes: t.freeBacAndSyringes, freeShipping: t.freeShipping, monthlyCreditCents: t.monthlyCreditCents, pointsMultiplierPct: t.pointsMultiplierPct, supplyPerks: null, active: true }
    expect((await tiersPUT(req('http://x', { method: 'PUT', body: { ...base, perks: ['ZZ Members-only lab tours', 'ZZ Quarterly research call'] } }))).status).toBe(200)
    const plan = buildPlans(await getTierBenefits()).find((p) => p.tier === 'CLUB')!
    expect(plan.features).toEqual(expect.arrayContaining(['ZZ Members-only lab tours', 'ZZ Quarterly research call']))
    expect(plan.features).not.toContain('Priority support')
    await tiersPUT(req('http://x', { method: 'PUT', body: { ...base, perks: DEFAULT_TIER_PERKS.CLUB } }))
    expect((await prisma.tierBenefitOverride.findUniqueOrThrow({ where: { tier: 'CLUB' } })).perks).toBeNull()
  })

  it('a new price reaches current members only when chosen, and only from their next renewal invoice', async () => {
    asAdmin()
    const t = (await getTierBenefits()).PLUS
    const base = { tier: 'PLUS', monthlyPriceCents: t.monthlyPriceCents, permanentDiscountPct: t.permanentDiscountPct, freePeptideCreditsPerPeriod: t.freePeptideCreditsPerPeriod, freeBacAndSyringes: t.freeBacAndSyringes, freeShipping: t.freeShipping, monthlyCreditCents: t.monthlyCreditCents, pointsMultiplierPct: t.pointsMultiplierPct, supplyPerks: null, active: true }
    const u = await makeUser({ tag: 'merch-rate' })
    const m = await prisma.membership.create({ data: { userId: u.id, tier: 'PLUS', status: 'ACTIVE', monthlyPriceCents: 15000, renewsAt: new Date(Date.now() + DAY) } })

    // New signups only: the member is untouched.
    await tiersPUT(req('http://x', { method: 'PUT', body: { ...base, monthlyPriceCents: 16500 } }))
    expect((await prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).nextMonthlyPriceCents).toBeNull()

    const reach = await (await tiersReachPOST(req('http://x', { body: { tier: 'PLUS', monthlyPriceCents: 17500 } }))).json()
    expect(reach.differ).toBeGreaterThanOrEqual(1)
    const res = await tiersPUT(req('http://x', { method: 'PUT', body: { ...base, monthlyPriceCents: 17500, applyPriceToExisting: true } }))
    expect((await res.json()).existing.moved).toBeGreaterThanOrEqual(1)
    const after = await prisma.membership.findUniqueOrThrow({ where: { id: m.id } })
    expect(after.monthlyPriceCents).toBe(15000) // the current period is never changed
    expect(after.nextMonthlyPriceCents).toBe(17500)
    expect(await prisma.auditLog.count({ where: { action: 'membership.tier.rate-change-existing', entityId: 'PLUS' } })).toBeGreaterThan(0)

    expect(renewalAmount({ monthlyPriceCents: 15000, nextMonthlyPriceCents: 17500 }, 0)).toEqual({
      amountCents: 17500,
      promote: { monthlyPriceCents: 17500, nextMonthlyPriceCents: null, nextPriceSetAt: null },
    })

    // The renewal invoice bills the new rate and makes it the member's rate.
    const labels = (await getTierBenefits()).PLUS
    await prisma.product.upsert({
      where: { slug: 'vitality-membership' },
      update: {},
      create: { slug: 'vitality-membership', name: 'Vitality Membership', description: 'zz', price: 2500, status: 'DRAFT' },
    })
    const mp = await prisma.product.findUniqueOrThrow({ where: { slug: 'vitality-membership' }, include: { variants: true } })
    const planName = labels.label === 'Vital Plus' ? 'Vital Plus Membership' : labels.label
    if (!mp.variants.some((v) => v.name === planName)) await prisma.productVariant.create({ data: { productId: mp.id, name: planName, price: 15000 } })
    expect((await monthlyGET(req('http://x/api/cron/membership-monthly'))).status).toBe(200)
    const renewed = await prisma.membership.findUniqueOrThrow({ where: { id: m.id } })
    const invoice = await prisma.order.findUniqueOrThrow({ where: { id: renewed.pendingInvoiceOrderId! } })
    expect(invoice.total).toBe(17500)
    expect(renewed.monthlyPriceCents).toBe(17500)
    expect(renewed.nextMonthlyPriceCents).toBeNull()
  })
})

describe('promotion banner', () => {
  it('only for everyone-promos; the live one shows', async () => {
    asAdmin()
    const base = { name: `ZZ sale ${uniq()}`, kind: 'PERCENT_OFF', percentOff: 5, startsAt: new Date(Date.now() - DAY).toISOString(), endsAt: new Date(Date.now() + DAY).toISOString(), active: true, priority: 50, stackable: true }
    expect((await promoPOST(req('http://x', { body: { ...base, audience: 'MEMBERS', bannerText: 'ZZ members sale' } }))).status).toBe(400)
    expect((await promoPOST(req('http://x', { body: { ...base, audience: 'EVERYONE', bannerText: 'ZZ Sitewide 5% off this week' } }))).status).toBeLessThan(300)
    expect((await liveBanner())?.text).toBe('ZZ Sitewide 5% off this week')
    await prisma.promotion.deleteMany({ where: { name: base.name } })
  })
})

describe('data exports', () => {
  it('admin only, retail data only, audited', async () => {
    setSession(await makeUser({ tag: 'merch-exp-cust' }))
    expect((await exportsGET(req('http://x/api/admin/exports?kind=products'))).status).toBe(401)
    asAdmin()
    const p = await product([4321])
    await prisma.productEconomics.create({ data: { productId: p.id, variantKey: p.variants[0].id, variantId: p.variants[0].id, supplierCost: 1234, wholesalePrice: 2222 } })
    const res = await exportsGET(req('http://x/api/admin/exports?kind=products'))
    expect(res.status).toBe(200)
    const csv = await res.text()
    expect(csv.split('\n')[0]).toBe('product_id,product,slug,category,status,size_id,size,sku,price,member_price,stock')
    expect(csv).toContain('43.21')
    expect(csv).not.toContain('12.34')
    expect(csv).not.toContain('22.22')
    const members = await (await exportsGET(req('http://x/api/admin/exports?kind=members&from=2000-01-01'))).text()
    expect(members.split('\n')[0]).toContain('next_monthly_price')
    expect((await exportsGET(req('http://x/api/admin/exports?kind=nope'))).status).toBe(400)
    expect(await prisma.auditLog.count({ where: { action: 'export.download', userId: admin.id } })).toBeGreaterThan(0)
  })
})
