import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { setDataCacheEnabled } from '@/lib/data-cache'
import { getShopCategoryCards, getShopNavCategories } from '@/lib/catalog'
import { PATCH as catPATCH } from '@/app/api/admin/categories/[id]/route'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('category order and hide switch', () => {
  let admin: { id: string; email: string }
  const patch = (id: string, body: unknown) => catPATCH(req('http://localhost/x', { method: 'PATCH', body }), params({ id }))
  beforeAll(async () => {
    admin = await makeUser({ tag: 'catorder-admin', role: 'ADMIN' })
    setDataCacheEnabled(false)
  })
  afterAll(() => setDataCacheEnabled(null))

  it('the store lists categories in the admin order and leaves hidden ones out of menus and /shop', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const u = uniq()
    const a = await prisma.category.create({ data: { name: `ZZ A ${u}`, slug: `zz-a-${u}` } })
    const b = await prisma.category.create({ data: { name: `ZZ B ${u}`, slug: `zz-b-${u}` } })
    for (const c of [a, b]) {
      await prisma.product.create({ data: { name: `ZZ-TEST ${c.slug}`, slug: `zz-p-${c.slug}`, description: 'x', price: 100, status: 'ACTIVE', categoryId: c.id } })
    }
    const order = async () => (await getShopNavCategories()).map((c) => c.slug).filter((s) => s.endsWith(u))
    expect(await order()).toEqual([a.slug, b.slug]) // same sortOrder → by name

    expect((await patch(b.id, { sortOrder: -500 })).status).toBe(200)
    expect(await order()).toEqual([b.slug, a.slug])

    expect((await patch(b.id, { hidden: true })).status).toBe(200)
    expect(await order()).toEqual([a.slug])
    expect((await getShopCategoryCards()).some((c) => c.slug === b.slug)).toBe(false)

    const log = await prisma.auditLog.findFirst({ where: { action: 'category.update', entityId: b.id }, orderBy: { createdAt: 'desc' } })
    expect(JSON.parse(String(log!.metadata)).changes.hidden).toEqual({ from: false, to: true })

    expect((await patch(b.id, { sortOrder: 5000 })).status).toBe(400)
  })
})
