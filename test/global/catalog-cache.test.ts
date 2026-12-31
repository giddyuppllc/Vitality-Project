import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { cached, clearDataCache, dataCacheStats, invalidateTags, setDataCacheEnabled } from '@/lib/data-cache'
import { getCoaList, getFeaturedProducts, getProductCoas, getProductDetail, getProductList } from '@/lib/catalog'
import { getRelatedProducts } from '@/lib/recommendations'
import { decrementStock } from '@/lib/inventory'
import { setProductStatus } from '@/lib/products'
import { PATCH as pricingPATCH } from '@/app/api/admin/pricing/route'
import { PATCH as variantPATCH } from '@/app/api/admin/products/[id]/variants/[variantId]/route'
import { POST as coaPOST } from '@/app/api/admin/coa/route'
import { GET as memberPricingGET } from '@/app/api/membership/pricing/route'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('data cache — the guarantees the store relies on', () => {
  beforeEach(() => {
    setDataCacheEnabled(true)
    clearDataCache()
  })
  afterAll(() => setDataCacheEnabled(null))

  it('is off under test unless a test turns it on', async () => {
    setDataCacheEnabled(null)
    let n = 0
    await cached('k-off', ['t'], 60_000, async () => ++n)
    await cached('k-off', ['t'], 60_000, async () => ++n)
    expect(n).toBe(2)
  })

  it('serves a hit as a copy (a caller cannot change the shared entry)', async () => {
    let n = 0
    const load = async () => ({ n: ++n, at: new Date(0) })
    const a = await cached('k1', ['t'], 60_000, load)
    a.n = 999
    const b = await cached('k1', ['t'], 60_000, load)
    expect(n).toBe(1)
    expect(b.n).toBe(1)
    expect(b.at).toBeInstanceOf(Date)
  })

  it('invalidating a tag forces the next read to load again', async () => {
    let n = 0
    await cached('k2', ['t2'], 60_000, async () => ++n)
    invalidateTags('t2')
    expect(await cached('k2', ['t2'], 60_000, async () => ++n)).toBe(2)
    invalidateTags('other')
    expect(await cached('k2', ['t2'], 60_000, async () => ++n)).toBe(2)
  })

  it('never keeps a read that raced a write (read began before the invalidation)', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const slow = cached('k3', ['t3'], 60_000, async () => {
      await gate
      return 'old'
    })
    invalidateTags('t3') // the write lands while the read is still running
    release()
    expect(await slow).toBe('old') // that caller's request started before the write
    expect(await cached('k3', ['t3'], 60_000, async () => 'new')).toBe('new')
    expect(dataCacheStats().discarded).toBeGreaterThan(0)
  })

  it('expires hard at the TTL (no stale-while-revalidate)', async () => {
    let n = 0
    await cached('k4', ['t4'], 1, async () => ++n)
    await new Promise((r) => setTimeout(r, 5))
    expect(await cached('k4', ['t4'], 1, async () => ++n)).toBe(2)
  })

  it('concurrent misses share one load', async () => {
    let n = 0
    const load = async () => {
      await new Promise((r) => setTimeout(r, 10))
      return ++n
    }
    const [a, b] = await Promise.all([cached('k5', ['t5'], 60_000, load), cached('k5', ['t5'], 60_000, load)])
    expect([a, b, n]).toEqual([1, 1, 1])
  })
})

describe('catalogue cache — admin edits show at once; no cost ever cached', () => {
  let admin: { id: string; email: string }
  let pid: string
  let vid: string
  let slug: string
  beforeAll(async () => {
    setDataCacheEnabled(true)
    clearDataCache()
    admin = await makeUser({ tag: 'catcache-admin', role: 'ADMIN' })
    slug = `zz-cat-${uniq()}`
    const p = await prisma.product.create({
      data: {
        name: `ZZ Cat ${slug}`,
        slug,
        description: 'zz',
        price: 9500,
        cost: 1234,
        featured: true,
        status: 'ACTIVE',
        variants: { create: [{ name: '10 mg', price: 9500, inventory: 5 }] },
      },
      include: { variants: true },
    })
    pid = p.id
    vid = p.variants[0].id
  })
  afterAll(() => setDataCacheEnabled(null))
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

  it('cached entries carry no cost of goods', async () => {
    const detail = await getProductDetail(slug)
    expect(detail).not.toBeNull()
    expect(detail).not.toHaveProperty('cost')
    const list = await getProductList({})
    const card = list.find((p) => p.id === pid)!
    expect(card).toBeTruthy()
    expect(card).not.toHaveProperty('cost')
    expect(card).not.toHaveProperty('description')
    for (const p of await getFeaturedProducts()) expect(p).not.toHaveProperty('cost')
    for (const p of await getRelatedProducts(pid, 4)) expect(p).not.toHaveProperty('cost')
    expect(JSON.stringify([detail, list])).not.toMatch(/supplierCost|"cost"/)
  })

  it('a price saved in /admin/pricing is on the product page on the next view', async () => {
    expect((await getProductDetail(slug))!.variants[0].memberPrice).toBeNull()
    asAdmin()
    const res = await pricingPATCH(
      new NextRequest('http://x', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rows: [{ productId: pid, variantId: vid, price: 8800, memberPrice: 6999 }] }),
      }),
    )
    expect(res.status).toBe(200)
    const v = (await getProductDetail(slug))!.variants[0]
    expect([v.price, v.memberPrice]).toEqual([8800, 6999])
    expect((await getProductList({})).find((p) => p.id === pid)!.variants[0].price).toBe(8800)
  })

  it('a stock edit and a sale both show at once', async () => {
    asAdmin()
    await getProductDetail(slug)
    const res = await variantPATCH(req('http://localhost/x', { method: 'PATCH', body: { inventory: 2 } }), params({ id: pid, variantId: vid }))
    expect(res.status).toBe(200)
    expect((await getProductDetail(slug))!.variants[0].inventory).toBe(2)
    await decrementStock({ productId: pid, variantId: vid, quantity: 2 })
    expect((await getProductDetail(slug))!.variants[0].inventory).toBe(0)
  })

  it('a new CoA is listed at once (product page and /coa)', async () => {
    expect(await getProductCoas(slug, `ZZ Cat ${slug}`)).toHaveLength(0)
    await getCoaList('')
    asAdmin()
    const fd = new FormData()
    for (const [k, v] of Object.entries({ productName: `ZZ Cat ${slug}`, productSlug: slug, lotNumber: `ZZL-${uniq()}`, documentUrl: 'https://example.invalid/zz.pdf' })) fd.set(k, v)
    const res = await coaPOST(new NextRequest('http://localhost/api/admin/coa', { method: 'POST', body: fd }))
    expect(res.status).toBe(201)
    expect(await getProductCoas(slug, `ZZ Cat ${slug}`)).toHaveLength(1)
    expect((await getCoaList('')).records.some((r) => r.productSlug === slug)).toBe(true)
  })

  it('archiving a product takes it off the store at once', async () => {
    expect(await getProductDetail(slug)).not.toBeNull()
    await setProductStatus(pid, 'ARCHIVED', { source: 'test' })
    expect(await getProductDetail(slug)).toBeNull()
    expect((await getProductList({})).some((p) => p.id === pid)).toBe(false)
  })

  it('pages derived from the snapshot match what the database queries returned', async () => {
    await setProductStatus(pid, 'ACTIVE', { source: 'test' })
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id)
    const active = { status: 'ACTIVE' as const }
    // Name order is the database's (its collation, not JavaScript's).
    const nameOf = new Map((await prisma.product.findMany({ where: active, select: { id: true, name: true } })).map((p) => [p.id, p.name]))
    expect((await getProductList({ sort: 'name-asc' })).map((p) => nameOf.get(p.id))).toEqual(
      (await prisma.product.findMany({ where: active, orderBy: { name: 'asc' }, select: { name: true } })).map((p) => p.name),
    )
    // Newest first (products created in the same millisecond may come in either order).
    const created = new Map((await prisma.product.findMany({ where: active, select: { id: true, createdAt: true } })).map((p) => [p.id, p.createdAt.getTime()]))
    const newest = (await getProductList({ sort: 'newest' })).map((p) => created.get(p.id)!)
    expect(newest).toEqual([...created.values()].sort((a, b) => b - a))
    const featured = await getProductList({})
    expect(new Set(ids(featured))).toEqual(new Set(ids(await prisma.product.findMany({ where: active }))))
    const isFeatured = new Set(ids(await prisma.product.findMany({ where: { ...active, featured: true } })))
    const flags = featured.map((p) => isFeatured.has(p.id))
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a))) // featured first

    const dbDetail = await prisma.product.findUnique({
      where: { slug },
      include: { images: { orderBy: { position: 'asc' } }, variants: { orderBy: { price: 'asc' } }, reviews: { where: { approved: true } } },
    })
    const detail = (await getProductDetail(slug))!
    expect(detail.variants.map((v) => [v.id, v.price, v.memberPrice, v.inventory])).toEqual(dbDetail!.variants.map((v) => [v.id, v.price, v.memberPrice, v.inventory]))
    expect(detail.images.map((i) => i.url)).toEqual(dbDetail!.images.map((i) => i.url))

    const { queryRelatedProducts } = await import('@/lib/recommendations')
    expect(new Set(ids(await getRelatedProducts(pid, 4)))).toEqual(new Set(ids(await queryRelatedProducts(pid, 4))))
  })

  it('approved reviews show with the reviewer name; unapproved ones do not', async () => {
    const u = await makeUser({ tag: 'catcache-reviewer' })
    await prisma.review.create({ data: { productId: pid, userId: u.id, rating: 5, title: 'zz yes', approved: true } })
    await prisma.review.create({ data: { productId: pid, userId: u.id, rating: 1, title: 'zz no', approved: false } })
    clearDataCache() // written straight to the DB above, not through the app
    const r = (await getProductDetail(slug))!.reviews
    expect(r.map((x) => [x.title, x.user.name])).toEqual([['zz yes', u.name]])
    expect(r[0]).not.toHaveProperty('userId')
  })

  it('a caller cannot change the shared snapshot', async () => {
    const a = await getProductList({})
    a.splice(0, a.length)
    const d = (await getProductDetail(slug))!
    d.variants.length = 0
    expect((await getProductList({})).length).toBeGreaterThan(0)
    expect((await getProductDetail(slug))!.variants.length).toBe(1)
  })

  it('every admin route that writes catalogue tables revalidates the cache', () => {
    // Guard for future routes: a write to these tables in an admin API without
    // revalidateCatalog() would leave shoppers on old prices for up to the TTL.
    const root = path.resolve(__dirname, '../../src/app/api')
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile() && d.name === 'route.ts')
      .map((d) => path.join(d.parentPath, d.name))
    const writes = /\.(product|productVariant|productImage|category|certificateOfAnalysis)\.(create|update|upsert|delete|createMany|updateMany|deleteMany)\b|\breview\.(update|delete)\b/
    const offenders = files.filter((f) => {
      const src = readFileSync(f, 'utf8')
      return f.includes(`${path.sep}admin${path.sep}`) && writes.test(src) && !src.includes('revalidateCatalog')
    })
    expect(offenders.map((f) => path.relative(root, f))).toEqual([])
  })
})

describe('GET /api/membership/pricing — member prices are per shopper, never shared', () => {
  const get = (host = 'vitalityproject.global') =>
    memberPricingGET(new NextRequest(`http://${host}/api/membership/pricing`, { headers: { host } }))

  it('a member gets their tier; the response is private and uncached', async () => {
    const m = await makeUser({ tag: 'mpapi-plus', tier: 'PLUS' })
    setSession(m)
    const res = await get()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.json()).toEqual({ isMember: true, discountPct: 10, tierLabel: 'Vital Plus' })
  })

  it('a guest, a non-member and a lapsed member get regular prices', async () => {
    setSession(null)
    expect((await (await get()).json()).isMember).toBe(false)
    setSession(await makeUser({ tag: 'mpapi-none' }))
    expect((await (await get()).json()).isMember).toBe(false)
    setSession(await makeUser({ tag: 'mpapi-lapsed', tier: 'PLUS', status: 'PAST_DUE' }))
    expect((await (await get()).json()).isMember).toBe(false)
  })

  it('a tenant (gym) storefront shows regular prices, as before', async () => {
    setSession(await makeUser({ tag: 'mpapi-tenant', tier: 'PREMIUM' }))
    expect((await (await get('some-gym.vitalityproject.global')).json()).isMember).toBe(false)
  })
})
