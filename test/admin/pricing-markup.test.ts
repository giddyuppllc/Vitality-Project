import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { clearDataCache, setDataCacheEnabled } from '@/lib/data-cache'
import { getProductDetail } from '@/lib/catalog'
import {
  belowCost,
  belowRetail,
  kitFromVial,
  marginOf,
  markupOf,
  pctOff,
  priceFromMarkup,
  profitOf,
  roundRetail,
  stepMarkup,
  vialFromKit,
} from '@/lib/admin/markup'
import { csvToPatches, pricingCsv } from '@/lib/admin/pricing-csv'
import { loadPricingRows } from '@/lib/admin/pricing-grid'
import { GET, PATCH } from '@/app/api/admin/pricing/route'
import { GET as publicProducts } from '@/app/api/products/route'
import { POST as cartPOST } from '@/app/api/cart/route'
import { GET as memberPricingGET } from '@/app/api/membership/pricing/route'
import { makeUser, req, setSession } from '../helpers'

// Obviously fake money only (the repo is public).

describe('markup math (pricing sheet)', () => {
  it('kit = vial × 10, and back', () => {
    expect(kitFromVial(1234)).toBe(12340)
    expect(vialFromKit(12340)).toBe(1234)
    expect(vialFromKit(12345)).toBe(1235) // nearest cent
  })

  it('markup, margin, profit, % off', () => {
    expect(markupOf(3000, 1000)).toBe(200)
    expect(marginOf(3000, 1000)).toBe(66.7)
    expect(profitOf(3000, 1000)).toBe(2000)
    expect(pctOff(2700, 3000)).toBe(10)
    expect(markupOf(3000, null)).toBeNull()
    expect(markupOf(3000, 0)).toBeNull()
  })

  it('price from a markup, with each retail ending', () => {
    expect(priceFromMarkup(1000, 150, 'none')).toBe(2500)
    expect(priceFromMarkup(1000, 150, '99')).toBe(2499)
    expect(priceFromMarkup(1000, 150, '00')).toBe(2500)
    expect(priceFromMarkup(1111, 100, 'none')).toBe(2222)
    expect(priceFromMarkup(1111, 100, '99')).toBe(2199)
    expect(roundRetail(40, '99')).toBe(99) // never below $0.99
    expect(roundRetail(40, '00')).toBe(100)
    expect(priceFromMarkup(0, 100, '99')).toBe(0)
  })

  it('steppers: ±1, ±5 with shift, never below −99%', () => {
    expect(stepMarkup(100, 1)).toBe(101)
    expect(stepMarkup(100, -1, true)).toBe(95)
    expect(stepMarkup(null, 1)).toBe(101)
    expect(stepMarkup(-98, -1, true)).toBe(-99)
  })

  it('member = X% below retail', () => {
    expect(belowRetail(10000, 15)).toBe(8500)
    expect(belowRetail(9999, 10, '99')).toBe(8999)
  })

  it('below-cost warning', () => {
    expect(belowCost(900, 1000)).toBe(true)
    expect(belowCost(1000, 1000)).toBe(false)
    expect(belowCost(900, null)).toBe(false)
    expect(belowCost(null, 1000)).toBe(false)
  })
})

describe('pricing sheet saves (audited, live at once, cost never public)', () => {
  let admin: { id: string; email: string }
  let pid: string
  let vid: string
  let slug: string
  const json = (method: string, body?: unknown) =>
    new NextRequest('http://x/api/admin/pricing', { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

  beforeAll(async () => {
    admin = await makeUser({ tag: 'markup-admin', role: 'ADMIN' })
    slug = `zz-markup-${Date.now().toString(36)}`
    const p = await prisma.product.create({
      data: { name: 'ZZ Markup', slug, description: 'zz', price: 5000, status: 'ACTIVE', variants: { create: [{ name: '10 mg', price: 5000 }, { name: '20 mg', price: 9000 }] } },
      include: { variants: { orderBy: { price: 'asc' } } },
    })
    pid = p.id
    vid = p.variants[0].id
  })
  afterAll(() => setDataCacheEnabled(null))

  it('dry run: shows the changes, saves nothing, audits nothing', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const before = await prisma.auditLog.count({ where: { action: { in: ['pricing.update', 'price.change'] } } })
    const res = await PATCH(json('PATCH', { rows: [{ productId: pid, variantId: vid, price: 4999, supplierCost: 1111 }], dryRun: true }))
    expect(res.status).toBe(200)
    const d = await res.json()
    expect(d.preview).toBe(true)
    expect(d.changed).toBe(2)
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: vid } })).price).toBe(5000)
    expect(await prisma.auditLog.count({ where: { action: { in: ['pricing.update', 'price.change'] } } })).toBe(before)
  })

  it('apply: the live size price changes, Product.price follows, the store cache is refreshed, every change is in the price history', async () => {
    setDataCacheEnabled(true)
    clearDataCache()
    expect((await getProductDetail(slug))?.variants.find((v) => v.id === vid)?.price).toBe(5000) // now cached
    setSession({ ...admin, role: 'ADMIN' })
    const res = await PATCH(json('PATCH', { rows: [{ productId: pid, variantId: vid, price: 4499, memberPrice: 3999, supplierCost: 1111 }] }))
    expect(res.status).toBe(200)
    expect((await getProductDetail(slug))?.variants.find((v) => v.id === vid)?.price).toBe(4499) // not the cached 5000
    expect((await prisma.product.findUniqueOrThrow({ where: { id: pid } })).price).toBe(4499) // derived
    expect(await prisma.auditLog.count({ where: { action: 'pricing.update' } })).toBeGreaterThan(0)
    const hist = await prisma.auditLog.findMany({ where: { action: 'price.change', entityId: pid } })
    const fields = hist.map((h) => JSON.parse(h.metadata!).field)
    expect(fields).toEqual(expect.arrayContaining(['price', 'memberPrice', 'supplierCost']))
    expect(hist.every((h) => h.userId === admin.id)).toBe(true)
    setDataCacheEnabled(null)
  })

  it('a product with no size gets a "Standard" size when priced in the sheet (one price per unit)', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const p = await prisma.product.create({ data: { name: 'ZZ Unsized', slug: `zz-uns-${Date.now().toString(36)}`, description: 'zz', price: 2000, status: 'ACTIVE' } })
    const res = await PATCH(json('PATCH', { rows: [{ productId: p.id, variantId: null, price: 2500 }] }))
    expect(res.status).toBe(200)
    const v = await prisma.productVariant.findMany({ where: { productId: p.id } })
    expect(v).toHaveLength(1)
    expect(v[0]).toMatchObject({ name: 'Standard', price: 2500 })
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).price).toBe(2500)
  })

  it('CSV: a kit cost becomes the vial cost (÷10) and the export carries both', async () => {
    const rows = await loadPricingRows()
    const r = rows.find((x) => x.variantId === vid)!
    expect(pricingCsv([r])).toContain('supplier_cost_kit')
    expect(pricingCsv([r])).toContain('111.10') // kit = 11.11 × 10
    const parsed = csvToPatches(`product_link,size,supplier_cost_kit\n${slug},10 mg,200.00\n`, rows)
    expect(parsed.patches[0].supplierCost).toBe(2000)
  })

  it('cost never leaves admin: public products, cart, member pricing, catalogue', async () => {
    const u = await makeUser({ tag: 'markup-shopper' })
    setSession(u)
    const bodies = [
      JSON.stringify(await (await publicProducts(new NextRequest('http://x/api/products?limit=200'))).json()),
      JSON.stringify(await (await cartPOST(req('/api/cart', { body: { items: [{ productId: pid, variantId: vid, quantity: 1 }] } }))).json()),
      JSON.stringify(await (await memberPricingGET(req('/api/membership/pricing'))).json()),
      JSON.stringify(await getProductDetail(slug)),
    ]
    expect(bodies[0]).toContain(slug)
    for (const b of bodies) {
      expect(b).not.toMatch(/supplierCost|supplierRef|marketMedian|wholesalePrice|economics|"cost"/)
      expect(b).not.toContain('1111')
    }
    setSession(u)
    expect((await GET(json('GET'))).status).toBe(401)
  })
})

describe('▲/▼ markup steps always move the price the right way', async () => {
  const { stepPrice, nextRoundingPoint } = await import('@/lib/admin/markup')
  it('next rounding point, each ending, both ways', () => {
    expect(nextRoundingPoint(9500, 1, '99')).toBe(9599)
    expect(nextRoundingPoint(9500, -1, '99')).toBe(9499)
    expect(nextRoundingPoint(9499, 1, '99')).toBe(9599)
    expect(nextRoundingPoint(9499, -1, '99')).toBe(9399)
    expect(nextRoundingPoint(9498, 1, '99')).toBe(9499)
    expect(nextRoundingPoint(9500, 1, '00')).toBe(9600)
    expect(nextRoundingPoint(9550, -1, '00')).toBe(9500)
    expect(nextRoundingPoint(9500, -1, '00')).toBe(9400)
    expect(nextRoundingPoint(9500, 1, 'none')).toBe(9501)
    expect(nextRoundingPoint(99, -1, '99')).toBeNull()
    expect(nextRoundingPoint(100, -1, '00')).toBeNull()
  })
  it('▲ from $95.00 with .99 endings never gives $94.99 (the audit case)', () => {
    // cost $47.50: 100% markup = $95.00; 101% = $95.475 → nearest .99 is $94.99.
    expect(stepPrice(9500, 4750, 1, false, '99')).toBe(9599)
    expect(stepPrice(9500, 4750, -1, false, '99')).toBe(9499)
  })
  it('every step in every ending moves strictly in its direction', () => {
    for (const rounding of ['99', '00', 'none'] as const)
      for (const cost of [137, 999, 1500, 4750, 12345])
        for (let price = 150; price < 40000; price += 487)
          for (const big of [false, true]) {
            const up = stepPrice(price, cost, 1, big, rounding)
            expect(up, `${rounding} ${cost} ${price} up`).not.toBeNull()
            expect(up!).toBeGreaterThan(price)
            const down = stepPrice(price, cost, -1, big, rounding)
            if (down != null) expect(down, `${rounding} ${cost} ${price} down`).toBeLessThan(price)
          }
  })
  it('a big (shift) step follows the markup when it moves the price', () => {
    // cost $10, price $20 (100%) → 105% = $20.50 → .99 ending → $20.99
    expect(stepPrice(2000, 1000, 1, true, '99')).toBe(2099)
  })
})
