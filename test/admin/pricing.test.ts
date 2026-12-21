import { beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { GET, PATCH } from '@/app/api/admin/pricing/route'
import { POST as IMPORT } from '@/app/api/admin/pricing/import/route'
import { GET as publicProducts } from '@/app/api/products/route'
import { makeUser, setSession } from '../helpers'

const json = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

describe('admin pricing & margins', () => {
  let admin: { id: string; email: string }
  let pid: string
  let vid: string
  let slug: string
  beforeAll(async () => {
    admin = await makeUser({ tag: 'pricing-admin', role: 'ADMIN' })
    slug = `zz-price-${Date.now().toString(36)}`
    const p = await prisma.product.create({
      data: { name: 'ZZ Price', slug, description: 'zz', price: 9500, status: 'ACTIVE', variants: { create: [{ name: '20 mg', price: 9500 }] } },
      include: { variants: true },
    })
    pid = p.id
    vid = p.variants[0].id
  })
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
  const row = async () => (await (await GET(json('http://x/api/admin/pricing', 'GET'))).json()).rows.find((r: { productId: string }) => r.productId === pid)

  it('only admins', async () => {
    const u = await makeUser({ tag: 'pricing-cust' })
    setSession(u)
    expect((await GET(json('http://x/api/admin/pricing', 'GET'))).status).toBe(401)
    expect((await PATCH(json('http://x', 'PATCH', { rows: [{ productId: pid, variantId: vid, price: 1 }] }))).status).toBe(401)
  })

  it('saves regular, member, cost, market and wholesale; audited', async () => {
    asAdmin()
    const res = await PATCH(json('http://x', 'PATCH', { rows: [{ productId: pid, variantId: vid, memberPrice: 6999, supplierCost: 1500, marketMedian: 13000, wholesalePrice: 4500, supplierRef: 'ZZ-REF-1' }] }))
    expect(res.status).toBe(200)
    expect((await res.json()).changed).toBe(5)
    expect(await row()).toMatchObject({ price: 9500, memberPrice: 6999, supplierCost: 1500, marketMedian: 13000, wholesalePrice: 4500, supplierRef: 'ZZ-REF-1' })
    expect(await prisma.auditLog.count({ where: { action: 'pricing.update' } })).toBeGreaterThan(0)
  })

  it('refuses a member price at or above regular, and a $0 regular price', async () => {
    asAdmin()
    expect((await PATCH(json('http://x', 'PATCH', { rows: [{ productId: pid, variantId: vid, memberPrice: 9500 }] }))).status).toBe(400)
    expect((await PATCH(json('http://x', 'PATCH', { rows: [{ productId: pid, variantId: vid, price: 0 }] }))).status).toBe(400)
    expect((await row()).memberPrice).toBe(6999)
  })

  it('CSV import: preview saves nothing; blank leaves alone; "-" clears; apply saves', async () => {
    asAdmin()
    const csv = `product_link,size,retail_price,member_price,wholesale_price,supplier_cost\n${slug},20mg,99.00,,-,\nno-such-product,10 mg,1.00,,,\n`
    const prev = await IMPORT(json('http://x', 'POST', { csv }))
    const p = await prev.json()
    expect(p.preview).toBe(true)
    expect(p.changed).toBe(2)
    expect(p.unmatched).toHaveLength(1)
    expect((await row()).price).toBe(9500) // preview rolled back
    const app = await IMPORT(json('http://x', 'POST', { csv, apply: true }))
    expect((await app.json()).changed).toBe(2)
    expect(await row()).toMatchObject({ price: 9900, memberPrice: 6999, wholesalePrice: null, supplierCost: 1500 })
  })

  it('cost, market and wholesale never reach the public product API', async () => {
    setSession(null)
    // The list caps at 100 and the shared test DB holds more, so fetch this
    // product by id too; check both responses for leaks.
    const { id } = await prisma.product.findUniqueOrThrow({ where: { slug }, select: { id: true } })
    const one = JSON.stringify(await (await publicProducts(new NextRequest(`http://x/api/products?ids=${id}`))).json())
    const list = JSON.stringify(await (await publicProducts(new NextRequest('http://x/api/products?limit=100'))).json())
    expect(one).toContain(slug)
    for (const text of [one, list]) expect(text).not.toMatch(/supplierCost|wholesalePrice|marketMedian|economics|"cost"/)
  })
})
