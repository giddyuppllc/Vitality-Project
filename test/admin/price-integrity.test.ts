import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { prisma } from '@/lib/prisma'
import { clearDataCache, setDataCacheEnabled } from '@/lib/data-cache'
import { getProductDetail, getProductList } from '@/lib/catalog'
import { computeCartTotal } from '@/lib/pricing'
import { loadPricingHealth } from '@/lib/admin/pricing-health'
import { POST as productPOST } from '@/app/api/admin/products/route'
import { PATCH as productPATCH } from '@/app/api/admin/products/[id]/route'
import { POST as variantPOST } from '@/app/api/admin/products/[id]/variants/route'
import { DELETE as variantDELETE, PATCH as variantPATCH } from '@/app/api/admin/products/[id]/variants/[variantId]/route'
import { GET as historyGET, POST as historyPOST } from '@/app/api/admin/products/[id]/price-history/route'
import { PATCH as pricingPATCH } from '@/app/api/admin/pricing/route'
import { POST as resyncPOST } from '@/app/api/admin/pricing-health/resync/route'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('one price per size — the root causes of "my edit didn’t take" and price reversions', () => {
  let admin: { id: string; email: string }
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
  beforeAll(async () => {
    admin = await makeUser({ tag: 'integrity-admin', role: 'ADMIN' })
  })
  afterAll(() => setDataCacheEnabled(null))

  async function sized(prices: number[], productPrice = 8000) {
    const p = await prisma.product.create({
      data: {
        name: `ZZ Int ${uniq()}`,
        slug: `zz-int-${uniq()}`,
        description: 'zz',
        price: productPrice,
        status: 'ACTIVE',
        variants: { create: prices.map((price, i) => ({ name: `${(i + 1) * 10} mg`, price, inventory: 5 })) },
      },
      include: { variants: { orderBy: { price: 'asc' } } },
    })
    return p
  }

  it('ROOT CAUSE 1: the product edit form saved Product.price, which checkout never charges — now ignored and reported', async () => {
    const p = await sized([6400, 9000])
    asAdmin()
    const res = await productPATCH(req('http://x', { method: 'PATCH', body: { price: 5500, name: p.name } }), params({ id: p.id }))
    expect(res.status).toBe(200)
    expect((await res.json()).ignored).toEqual(['price'])
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).price).toBe(8000) // not written
    // and checkout charges the size price
    const cart = await computeCartTotal([{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }])
    expect(cart.subtotal).toBe(6400)
  })

  it('ROOT CAUSE 2: a stale form overwrote newer values — now refused with 409 (product and size)', async () => {
    const p = await sized([6400, 9000])
    asAdmin()
    // Kevin's form was opened when the name was the old one; someone renamed it since.
    await prisma.product.update({ where: { id: p.id }, data: { name: `${p.name} renamed` } })
    const res = await productPATCH(req('http://x', { method: 'PATCH', body: { name: 'old tab edit', expected: { name: p.name } } }), params({ id: p.id }))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/since you opened it/)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).name).toBe(`${p.name} renamed`)

    // A size row opened at $64; the pricing sheet then set $59. The old row must not put $64 back.
    await pricingPATCH(req('http://x', { method: 'PATCH', body: { rows: [{ productId: p.id, variantId: p.variants[0].id, price: 5900 }] } }))
    const v = await variantPATCH(req('http://x', { method: 'PATCH', body: { price: 6600, expected: { price: 6400 } } }), params({ id: p.id, variantId: p.variants[0].id }))
    expect(v.status).toBe(409)
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: p.variants[0].id } })).price).toBe(5900)
  })

  it('ROOT CAUSE 3: saving a size price rewrote its stock from the stale form — saves are partial now', async () => {
    const p = await sized([6400])
    asAdmin()
    // a checkout takes 2 units after the form was opened (stock 5 → 3)
    await prisma.productVariant.update({ where: { id: p.variants[0].id }, data: { inventory: 3 } })
    const res = await variantPATCH(req('http://x', { method: 'PATCH', body: { price: 6600, expected: { price: 6400 } } }), params({ id: p.id, variantId: p.variants[0].id }))
    expect(res.status).toBe(200)
    expect(await prisma.productVariant.findUniqueOrThrow({ where: { id: p.variants[0].id } })).toMatchObject({ price: 6600, inventory: 3 })
  })

  it('Product.price is derived from the sizes in the same transaction as every size write', async () => {
    const p = await sized([6400, 9000])
    asAdmin()
    await variantPATCH(req('http://x', { method: 'PATCH', body: { price: 9500 } }), params({ id: p.id, variantId: p.variants[0].id }))
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).price).toBe(9000)
    const added = await (await variantPOST(req('http://x', { method: 'POST', body: { name: '5 mg', price: 3000 } }), params({ id: p.id }))).json()
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).price).toBe(3000)
    await variantDELETE(req('http://x', { method: 'DELETE' }), params({ id: p.id, variantId: added.id }))
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).price).toBe(9000)
    // $0 sizes are refused
    expect((await variantPOST(req('http://x', { method: 'POST', body: { name: 'free', price: 0 } }), params({ id: p.id }))).status).toBe(400)
  })

  it('the last size can’t be deleted (every sellable product keeps a price)', async () => {
    const p = await sized([6400])
    asAdmin()
    const res = await variantDELETE(req('http://x', { method: 'DELETE' }), params({ id: p.id, variantId: p.variants[0].id }))
    expect(res.status).toBe(400)
    expect(await prisma.productVariant.count({ where: { productId: p.id } })).toBe(1)
  })

  it('a new product is created with its first size, and Product.price = that size', async () => {
    asAdmin()
    const res = await productPOST(req('http://x', { body: { name: `ZZ New ${uniq()}`, description: 'zz', price: 4200, sizeName: '5 mg', sku: `ZZ-N-${uniq()}` } }))
    expect(res.status).toBe(201)
    const p = await res.json()
    const vs = await prisma.productVariant.findMany({ where: { productId: p.id } })
    expect(vs).toHaveLength(1)
    expect(vs[0]).toMatchObject({ name: '5 mg', price: 4200 })
    expect(p.price).toBe(4200)
  })

  it('every edit is visible on the store immediately (catalogue cache invalidated by each admin route)', async () => {
    const p = await sized([6400, 9000])
    setDataCacheEnabled(true)
    clearDataCache()
    const detail = async () => getProductDetail(p.slug)
    const sizePrice = async () => (await detail())?.variants.find((v) => v.id === p.variants[0].id)?.price
    expect(await sizePrice()).toBe(6400)
    asAdmin()
    await variantPATCH(req('http://x', { method: 'PATCH', body: { price: 6100 } }), params({ id: p.id, variantId: p.variants[0].id }))
    expect(await sizePrice()).toBe(6100)
    await pricingPATCH(req('http://x', { method: 'PATCH', body: { rows: [{ productId: p.id, variantId: p.variants[0].id, price: 6200 }] } }))
    expect(await sizePrice()).toBe(6200)
    await productPATCH(req('http://x', { method: 'PATCH', body: { name: `${p.name} v2` } }), params({ id: p.id }))
    expect((await detail())?.name).toBe(`${p.name} v2`)
    const added = await (await variantPOST(req('http://x', { method: 'POST', body: { name: '1 mg', price: 1500 } }), params({ id: p.id }))).json()
    expect((await detail())?.variants.some((v) => v.id === added.id)).toBe(true)
    expect((await getProductList({})).find((x) => x.id === p.id)).toBeTruthy()
    await variantDELETE(req('http://x', { method: 'DELETE' }), params({ id: p.id, variantId: added.id }))
    expect((await detail())?.variants.some((v) => v.id === added.id)).toBe(false)
    setDataCacheEnabled(null)
  })

  it('price history lists every change (who, old, new, where) and reverts one with a click', async () => {
    const p = await sized([6400, 9000])
    asAdmin()
    await variantPATCH(req('http://x', { method: 'PATCH', body: { price: 7000 } }), params({ id: p.id, variantId: p.variants[0].id }))
    const { history } = await (await historyGET(req('http://x'), params({ id: p.id }))).json()
    const line = history.find((h: { field: string; source: string }) => h.field === 'price' && h.source === 'admin/products size edit')
    expect(line).toMatchObject({ from: 6400, to: 7000, by: admin.email, size: '10 mg', revertable: true })
    const r = await historyPOST(req('http://x', { body: { entryId: line.id } }), params({ id: p.id }))
    expect(r.status).toBe(200)
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: p.variants[0].id } })).price).toBe(6400)
    expect(await prisma.auditLog.count({ where: { action: 'price.revert', entityId: p.id } })).toBe(1)
    setSession(await makeUser({ tag: 'integrity-shopper' }))
    expect((await historyGET(req('http://x'), params({ id: p.id }))).status).toBe(401)
  })

  it('pricing health finds drift, $0 sizes, member ≥ store, below cost, missing cost — and re-derive fixes drift', async () => {
    const p = await sized([6400, 9000], 8000) // created with a drifted Product.price
    await prisma.productVariant.update({ where: { id: p.variants[1].id }, data: { memberPrice: 9500 } })
    await prisma.productEconomics.create({ data: { productId: p.id, variantKey: p.variants[0].id, variantId: p.variants[0].id, supplierCost: 7000 } })
    const zero = await sized([0, 5000], 5000)
    const mine = (await loadPricingHealth()).filter((i) => i.productId === p.id || i.productId === zero.id)
    const kinds = (id: string) => mine.filter((i) => i.productId === id).map((i) => i.kind)
    expect(kinds(p.id)).toEqual(expect.arrayContaining(['product-price-drift', 'member-not-below', 'below-cost', 'missing-cost']))
    expect(kinds(zero.id)).toContain('zero-price')
    asAdmin()
    expect((await resyncPOST()).status).toBe(200)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).price).toBe(6400)
    expect((await loadPricingHealth()).some((i) => i.productId === p.id && i.kind === 'product-price-drift')).toBe(false)
  })

  it('the product-price fallback is never hit for a product that has sizes (checkout reads sizes only)', async () => {
    const p = await sized([6400, 9000])
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const cart = await computeCartTotal(p.variants.map((v) => ({ productId: p.id, variantId: v.id, quantity: 1 })))
      expect(cart.subtotal).toBe(15400)
      expect(spy.mock.calls.some((c) => String(c[0]).includes('[pricing] FALLBACK'))).toBe(false)
    } finally {
      spy.mockRestore()
    }
  })

  it('after the 009b data step no active product is without a size, so the fallback cannot be hit', async () => {
    await prisma.product.create({ data: { name: `ZZ Legacy ${uniq()}`, slug: `zz-legacy-${uniq()}`, description: 'zz', price: 3300, status: 'ACTIVE' } })
    const sql = readFileSync('prisma/migrations-manual/009b_single_price_data.sql', 'utf8').replace(/^\s*(BEGIN|COMMIT);\s*$/gm, '')
    for (const stmt of sql.split(/;\s*\n/).map((s) => s.replace(/--.*$/gm, '').trim()).filter(Boolean)) await prisma.$executeRawUnsafe(stmt)
    const unsized = await prisma.product.count({ where: { status: 'ACTIVE', variants: { none: {} } } })
    expect(unsized).toBe(0)
    const drift = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `SELECT count(*)::int AS n FROM products p JOIN (SELECT "productId", MIN(price) m FROM product_variants WHERE price > 0 GROUP BY "productId") s ON s."productId" = p.id WHERE p.price <> s.m`,
    )
    expect(Number(drift[0].n)).toBe(0)
  })
})

describe('nothing else writes Product.price', () => {
  // Product.price is derived (lib/product-price syncProductPrice). Any other
  // write path re-creates the two-price bug. Allowed: the helper itself, and
  // creating a product together with its first size at the same price.
  const ALLOWED: Record<string, string> = {
    'src/lib/product-price.ts': 'the one helper',
    'src/app/api/admin/products/route.ts': 'create: Product.price = the first size, then syncProductPrice',
    'src/lib/membership-invoice.ts': 'hidden billing product (never sold in the store), create only — moved from membership/subscribe',
    'src/lib/vip/training-invoice.ts': 'hidden billing product (never sold in the store), create only',
  }
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = path.join(dir, f)
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : []
    })

  it('no product create/update/upsert outside the allow-list sets price', () => {
    const offenders: string[] = []
    for (const f of files('src')) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/\b(?:tx|prisma|db)\.product\.(create|update|updateMany|upsert)\(\{([\s\S]*?)\n\s*\}\)/g)) {
        if (/(^|[\s{,])price\s*:/.test(m[2]) && !ALLOWED[f.replace(/\\/g, '/')]) offenders.push(`${f}: product.${m[1]}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('the catalogue seed is create-only and holds no supplier cost', () => {
    const seed = readFileSync('prisma/seed-vitality-catalog.ts', 'utf8')
    expect(seed).not.toMatch(/\bcost\s*:/)
    expect(seed).toMatch(/update: \{\}, \/\/ never overwrite/)
    expect(seed).not.toMatch(/productVariant\.update\(/)
    expect(seed).toMatch(/SEED_FORCE was removed/)
  })
})
