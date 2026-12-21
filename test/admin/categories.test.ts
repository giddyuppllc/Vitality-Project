import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { clearDataCache, setDataCacheEnabled } from '@/lib/data-cache'
import { getShopNavCategories } from '@/lib/catalog'
import { GET as listGET, POST as createPOST } from '@/app/api/admin/categories/route'
import { PATCH as catPATCH, DELETE as catDELETE } from '@/app/api/admin/categories/[id]/route'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('admin categories API', () => {
  let admin: { id: string; email: string }
  let customer: { id: string; email: string }
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
  const create = (body: unknown) => createPOST(req('http://localhost/api/admin/categories', { method: 'POST', body }))
  const patch = (id: string, body: unknown) =>
    catPATCH(req(`http://localhost/api/admin/categories/${id}`, { method: 'PATCH', body }), params({ id }))
  const del = (id: string) => catDELETE(req(`http://localhost/api/admin/categories/${id}`, { method: 'DELETE' }), params({ id }))

  beforeAll(async () => {
    admin = await makeUser({ tag: 'cat-admin', role: 'ADMIN' })
    customer = await makeUser({ tag: 'cat-customer' })
  })
  afterAll(() => setDataCacheEnabled(null))

  it('admins only: anonymous and customers are refused and nothing is written', async () => {
    const name = `ZZ Cat Guard ${uniq()}`
    for (const who of [null, { ...customer, role: 'CUSTOMER' }]) {
      setSession(who)
      expect([401, 403]).toContain((await create({ name })).status)
      expect([401, 403]).toContain((await listGET(req('http://localhost/api/admin/categories'))).status)
    }
    expect(await prisma.category.count({ where: { name } })).toBe(0)
  })

  it('creates with a slug made from the name, audited; the picker list includes it', async () => {
    asAdmin()
    const u = uniq()
    const res = await create({ name: `ZZ Cat Make ${u}`, description: 'ZZ description' })
    expect(res.status).toBe(201)
    const row = await res.json()
    expect(row.slug).toBe(`zz-cat-make-${u}`)
    expect(row.description).toBe('ZZ description')
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'category.create', entityId: row.id } })
    expect(audit.userId).toBe(admin.id)
    const list = (await (await listGET(req('http://localhost/api/admin/categories'))).json()) as { id: string }[]
    expect(list.some((c) => c.id === row.id)).toBe(true)
    const counted = (await (await listGET(req('http://localhost/api/admin/categories?counts=1'))).json()) as { id: string; productCount: number }[]
    expect(counted.find((c) => c.id === row.id)?.productCount).toBe(0)
  })

  it('refuses a duplicate name (any case) or slug, and a malformed slug', async () => {
    asAdmin()
    const u = uniq()
    const a = await (await create({ name: `ZZ Cat Dup ${u}`, slug: `zz-dup-${u}` })).json()
    const sameName = await create({ name: `zz cat dup ${u}`, slug: `zz-dup2-${u}` })
    expect(sameName.status).toBe(409)
    expect((await sameName.json()).code).toBe('name-taken')
    const sameSlug = await create({ name: `ZZ Cat Other ${u}`, slug: `zz-dup-${u}` })
    expect(sameSlug.status).toBe(409)
    expect((await sameSlug.json()).code).toBe('slug-taken')
    expect((await create({ name: `ZZ Cat Bad ${u}`, slug: 'bad slug!' })).status).toBe(400)

    // Same rules on edit.
    const b = await (await create({ name: `ZZ Cat Dup B ${u}` })).json()
    const clash = await patch(b.id, { slug: a.slug, confirmSlugChange: true })
    expect(clash.status).toBe(409)
    expect((await clash.json()).code).toBe('slug-taken')
    expect((await patch(b.id, { name: a.name })).status).toBe(409)
    expect((await prisma.category.findUniqueOrThrow({ where: { id: b.id } })).slug).toBe(b.slug)
  })

  it('renames freely; a slug change needs confirmSlugChange; both audited with before/after', async () => {
    asAdmin()
    const u = uniq()
    const c = await (await create({ name: `ZZ Cat Ren ${u}` })).json()
    const renamed = await patch(c.id, { name: `ZZ Cat Renamed ${u}`, description: 'ZZ new words' })
    expect(renamed.status).toBe(200)
    const upd = await prisma.auditLog.findFirstOrThrow({ where: { action: 'category.update', entityId: c.id } })
    expect(JSON.parse(upd.metadata!).changes.name).toEqual({ from: `ZZ Cat Ren ${u}`, to: `ZZ Cat Renamed ${u}` })

    const unconfirmed = await patch(c.id, { slug: `zz-moved-${u}` })
    expect(unconfirmed.status).toBe(409)
    expect((await unconfirmed.json()).code).toBe('slug-change')
    expect((await prisma.category.findUniqueOrThrow({ where: { id: c.id } })).slug).toBe(c.slug)

    expect((await patch(c.id, { slug: `zz-moved-${u}`, confirmSlugChange: true })).status).toBe(200)
    expect((await prisma.category.findUniqueOrThrow({ where: { id: c.id } })).slug).toBe(`zz-moved-${u}`)
    expect(await prisma.auditLog.count({ where: { action: 'category.update', entityId: c.id } })).toBe(2)
    expect((await patch('zz-missing', { name: 'x' })).status).toBe(404)
  })

  it('delete is blocked while products use the category (with the count), allowed once empty', async () => {
    asAdmin()
    const u = uniq()
    const c = await (await create({ name: `ZZ Cat Del ${u}` })).json()
    const p = await prisma.product.create({
      data: { name: `ZZ-TEST cat ${u}`, slug: `zz-test-cat-${u}`, description: 'x', price: 1000, categoryId: c.id },
    })
    const blocked = await del(c.id)
    expect(blocked.status).toBe(409)
    const body = await blocked.json()
    expect(body.code).toBe('in-use')
    expect(body.productCount).toBe(1)
    expect(await prisma.category.count({ where: { id: c.id } })).toBe(1)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).categoryId).toBe(c.id)

    await prisma.product.update({ where: { id: p.id }, data: { categoryId: null } })
    expect((await del(c.id)).status).toBe(200)
    expect(await prisma.category.count({ where: { id: c.id } })).toBe(0)
    expect(await prisma.auditLog.count({ where: { action: 'category.delete', entityId: c.id } })).toBe(1)
    expect((await del(c.id)).status).toBe(404)
  })

  it('every change refreshes the cached store menu at once', async () => {
    setDataCacheEnabled(true)
    clearDataCache()
    asAdmin()
    const u = uniq()
    const c = await (await create({ name: `ZZ Cat Nav ${u}` })).json()
    // Not in the menu until it has an active product.
    expect((await getShopNavCategories()).some((x) => x.slug === c.slug)).toBe(false)
    const p = await prisma.product.create({
      data: { name: `ZZ-TEST nav ${u}`, slug: `zz-test-nav-${u}`, description: 'x', price: 1000, status: 'ACTIVE', categoryId: c.id },
    })
    clearDataCache() // the product was written straight to the DB, not through an admin route
    expect((await getShopNavCategories()).find((x) => x.slug === c.slug)?.name).toBe(`ZZ Cat Nav ${u}`)

    // Rename + new slug through the API: the very next read shows it (no TTL wait).
    await patch(c.id, { name: `ZZ Cat Nav Two ${u}`, slug: `zz-nav-two-${u}`, confirmSlugChange: true })
    const nav = await getShopNavCategories()
    expect(nav.find((x) => x.slug === `zz-nav-two-${u}`)?.name).toBe(`ZZ Cat Nav Two ${u}`)
    expect(nav.some((x) => x.slug === c.slug)).toBe(false)

    await prisma.product.delete({ where: { id: p.id } })
    clearDataCache()
    setDataCacheEnabled(null)
  })
})
