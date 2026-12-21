import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { prisma } from '@/lib/prisma'
import { coPurchasedProductIds, getBoughtTogether, MIN_SHARED_ORDERS } from '@/lib/bought-together'
import { GET as shareGET, POST as sharePOST, DELETE as shareDELETE } from '@/app/api/wishlist/share/route'
import { firstNameOnly, getSharedWishlist } from '@/lib/wishlist-share'
import SharedWishlistPage, { metadata as sharedMeta } from '@/app/(store)/wishlist/shared/[token]/page'
import OrdersPage from '@/app/(store)/account/orders/page'
import { pushRecent } from '@/hooks/useRecentlyViewed'
import { makeUser, req, setSession } from '../helpers'

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  redirect: (u: string) => {
    throw new Error(`redirect:${u}`)
  },
  notFound: () => {
    throw new Error('notFound')
  },
}))

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const mkProduct = (over: Record<string, unknown> = {}) =>
  prisma.product.create({ data: { name: `ZZ Extra ${uniq()}`, slug: `zz-extra-${uniq()}`, description: 'fixture', price: 4000, status: 'ACTIVE', ...over } })

async function paidOrder(lines: Array<{ productId: string; price?: number }>, over: Record<string, unknown> = {}) {
  return prisma.order.create({
    data: {
      orderNumber: `VP-ZZX${uniq().toUpperCase()}`,
      email: 'zz-extras@example.invalid',
      subtotal: 1,
      total: 1,
      paymentStatus: 'PAID',
      status: 'PROCESSING',
      items: { create: lines.map((l) => ({ productId: l.productId, name: 'ZZ line', price: l.price ?? 4000, quantity: 1, total: l.price ?? 4000 })) },
      ...over,
    },
  })
}


// The DB is shared by every test file: take this file's fixtures off sale
// afterwards so count-limited public listings elsewhere aren't crowded out.
afterAll(async () => {
  await prisma.product.updateMany({ where: { slug: { startsWith: 'zz-extra-' } }, data: { status: 'ARCHIVED' } })
})

describe('frequently bought together', () => {
  let a: { id: string }, b: { id: string }, c: { id: string }, d: { id: string }, gone: { id: string }
  beforeAll(async () => {
    ;[a, b, c, d] = await Promise.all([mkProduct(), mkProduct(), mkProduct(), mkProduct()])
    gone = await mkProduct({ status: 'ARCHIVED' })
    // a+b: 3 paid orders (one with b twice). a+c: 2 paid. a+d: 1 paid + unpaid/cancelled/freebie ones that must not count.
    await paidOrder([{ productId: a.id }, { productId: b.id }, { productId: b.id }])
    await paidOrder([{ productId: a.id }, { productId: b.id }, { productId: c.id }])
    await paidOrder([{ productId: a.id }, { productId: b.id }, { productId: c.id }, { productId: gone.id }])
    await paidOrder([{ productId: a.id }, { productId: gone.id }])
    await paidOrder([{ productId: a.id }, { productId: d.id }])
    await paidOrder([{ productId: a.id }, { productId: d.id }], { paymentStatus: 'UNPAID', status: 'PENDING' })
    await paidOrder([{ productId: a.id }, { productId: d.id }], { status: 'CANCELLED' })
    await paidOrder([{ productId: a.id }, { productId: d.id, price: 0 }])
  })

  it('counts distinct paid orders, ignoring unpaid, cancelled and $0 lines, with a minimum', async () => {
    const rows = await coPurchasedProductIds(a.id)
    expect(rows).toEqual([
      { productId: b.id, orders: 3 },
      { productId: c.id, orders: 2 },
      { productId: gone.id, orders: 2 },
    ])
    expect(MIN_SHARED_ORDERS).toBe(2)
  })

  it('returns live products only, flagged as from orders; falls back to related when no data', async () => {
    const t = await getBoughtTogether(a.id, 3)
    expect(t.source).toBe('orders')
    expect(t.products.map((p) => p.id)).toEqual([b.id, c.id])
    expect(JSON.stringify(t)).not.toMatch(/"cost"|wholesale|supplier|email/i)

    const lonely = await mkProduct()
    const f = await getBoughtTogether(lonely.id, 3)
    expect(f.source).toBe('related')
    expect(f.products.every((p) => p.id !== lonely.id)).toBe(true)
  })
})

describe('wishlist share', () => {
  it('requires sign-in for every method', async () => {
    setSession(null)
    expect((await shareGET()).status).toBe(401)
    expect((await sharePOST(req('/api/wishlist/share', { method: 'POST' }))).status).toBe(401)
    expect((await shareDELETE()).status).toBe(401)
  })

  it('create -> public read-only list (first name only, active products) -> new link replaces old -> revoke', async () => {
    const owner = await makeUser({ tag: 'share-owner' })
    await prisma.user.update({ where: { id: owner.id }, data: { name: 'Zelda Q Tester' } })
    const live = await mkProduct()
    const archived = await mkProduct({ status: 'ARCHIVED' })
    await prisma.wishlistItem.createMany({ data: [{ userId: owner.id, productId: live.id }, { userId: owner.id, productId: archived.id }] })
    setSession(owner)

    const created = await sharePOST(req('/api/wishlist/share', { method: 'POST' }))
    expect(created.status).toBe(201)
    const path1: string = (await created.json()).share.path
    const token1 = path1.split('/').pop()!
    expect(token1.length).toBeGreaterThanOrEqual(32)
    expect((await (await shareGET()).json()).share.path).toBe(path1)

    const list = await getSharedWishlist(token1)
    expect(list?.ownerFirstName).toBe('Zelda')
    expect(list?.products.map((p) => p.id)).toEqual([live.id])

    setSession(null) // a stranger opens the link
    const html = renderToStaticMarkup(await SharedWishlistPage({ params: Promise.resolve({ token: token1 }) }))
    expect(html).toContain('Zelda')
    expect(html).not.toContain('Tester')
    expect(html).not.toContain(owner.email)
    expect(sharedMeta.robots).toMatchObject({ index: false })

    setSession(owner)
    const path2: string = (await (await sharePOST(req('/api/wishlist/share', { method: 'POST' }))).json()).share.path
    expect(path2).not.toBe(path1)
    expect(await getSharedWishlist(token1)).toBeNull()

    await shareDELETE()
    expect(await getSharedWishlist(path2.split('/').pop()!)).toBeNull()
    await expect(SharedWishlistPage({ params: Promise.resolve({ token: path2.split('/').pop()! }) })).rejects.toThrow('notFound')
  })

  it('first name never falls back to anything else', () => {
    expect(firstNameOnly(null)).toBeNull()
    expect(firstNameOnly('   ')).toBeNull()
    expect(firstNameOnly('Ann-Marie Smith')).toBe('Ann-Marie')
    expect(firstNameOnly('<b>x</b> y')).toBe('bxb')
  })
})

describe('buy again on the order list', () => {
  it('each row links to the order and has a separate Buy again button (never nested), none for unsellable orders', async () => {
    const u = await makeUser({ tag: 'list-reorder' })
    const p = await mkProduct()
    const gone = await mkProduct({ status: 'ARCHIVED' })
    const o1 = await paidOrder([{ productId: p.id }], { userId: u.id })
    const o2 = await paidOrder([{ productId: gone.id }], { userId: u.id })
    setSession(u)
    const html = renderToStaticMarkup(await OrdersPage({ searchParams: Promise.resolve({}) }))
    expect(html).toContain(`/account/orders/${o1.id}`)
    expect(html).toContain(`/account/orders/${o2.id}`)
    expect((html.match(/Buy again/g) ?? []).length).toBe(1)
    // No <button> inside an <a>.
    for (const a of html.match(/<a\b[\s\S]*?<\/a>/g) ?? []) expect(a).not.toContain('<button')
  })
})

describe('recently viewed (refs only)', () => {
  it('keeps newest first, de-duplicated, capped', () => {
    let ids: string[] = []
    for (const id of ['a', 'b', 'c', 'a']) ids = pushRecent(ids, id, 3)
    expect(ids).toEqual(['a', 'c', 'b'])
    ids = pushRecent(ids, 'd', 3)
    expect(ids).toEqual(['d', 'a', 'c'])
  })
})
