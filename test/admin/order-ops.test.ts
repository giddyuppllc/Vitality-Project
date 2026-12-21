import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { parseCsv } from '@/lib/csv'
import { GET as exportGET } from '@/app/api/admin/orders/export/route'
import { POST as bulkPOST } from '@/app/api/admin/orders/bulk/route'
import { GET as slipsGET } from '@/app/api/admin/orders/packing-slips/route'
import { orderWhere, parseIds, parseOrderFilters } from '@/lib/admin/order-filters'
import { makeUser, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('admin order operations (bulk, packing slips, filtered export)', () => {
  let admin: { id: string; email: string }
  let product: { id: string }
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

  async function order(over: Record<string, unknown> = {}) {
    const u = uniq()
    return prisma.order.create({
      data: {
        orderNumber: `ZZ-OPS-${u}`,
        email: `zz-ops-${u}@example.invalid`,
        subtotal: 4500,
        total: 4500,
        items: { create: [{ productId: product.id, name: 'ZZ Peptide 10 mg', sku: 'ZZ-10', price: 4500, quantity: 2, total: 9000 }] },
        ...over,
      },
    })
  }

  beforeAll(async () => {
    admin = await makeUser({ tag: 'ops-admin', role: 'ADMIN' })
    product = await prisma.product.create({ data: { name: `ZZ ops ${uniq()}`, slug: `zz-ops-${uniq()}`, description: 'x', price: 4500 } })
  })

  it('filters parse safely and combine (status + date range + search)', async () => {
    const f = parseOrderFilters({ status: 'SHIPPED', payment: 'nope', from: '2026-01-01', to: 'garbage', q: '  abc ' })
    expect(f).toMatchObject({ status: 'SHIPPED', payment: undefined, from: '2026-01-01', to: '', q: 'abc' })
    const w = orderWhere(f) as { createdAt?: { gte?: Date; lte?: Date } }
    expect(w.createdAt?.gte?.toISOString()).toBe('2026-01-01T00:00:00.000Z')
    expect(w.createdAt?.lte).toBeUndefined()
    expect(parseIds('a1b2c3d4,a1b2c3d4, bad id ,<x>,zz12345678')).toEqual(['a1b2c3d4', 'zz12345678'])
  })

  it('CSV export follows the list filters, or the selected ids, with line items appended', async () => {
    asAdmin()
    const old = await order({ createdAt: new Date('2020-03-05T12:00:00Z') })
    const recent = await order({ status: 'PROCESSING' })

    const byDate = parseCsv(await (await exportGET(req('http://localhost/api/admin/orders/export?from=2020-03-05&to=2020-03-05'))).text())
    expect(byDate.map((r) => r.order_number)).toContain(old.orderNumber)
    expect(byDate.map((r) => r.order_number)).not.toContain(recent.orderNumber)

    const picked = parseCsv(await (await exportGET(req(`http://localhost/api/admin/orders/export?ids=${recent.id}`))).text())
    expect(picked).toHaveLength(1)
    expect(picked[0]).toMatchObject({ order_number: recent.orderNumber, status: 'PROCESSING', line_items: '2 x ZZ Peptide 10 mg', units: '2' })
    // Original columns still come first, in the same order.
    expect(Object.keys(picked[0]).slice(0, 3)).toEqual(['order_number', 'status', 'payment_status'])
  })

  it('bulk status runs each order through the normal update (audit per order + one summary)', async () => {
    asAdmin()
    const a = await order({ paymentStatus: 'PAID' })
    const b = await order({ paymentStatus: 'PAID' })
    const res = await bulkPOST(req('http://localhost/api/admin/orders/bulk', { method: 'POST', body: { ids: [a.id, b.id, 'zzmissing01'], status: 'SHIPPED' } }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ updated: 2, failed: 1 })
    expect((await prisma.order.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('SHIPPED')
    expect(await prisma.auditLog.count({ where: { entityId: a.id, action: 'order.status.shipped' } })).toBe(1)
    const summary = await prisma.auditLog.findFirstOrThrow({ where: { userId: admin.id, action: 'order.bulk_status' }, orderBy: { createdAt: 'desc' } })
    expect(JSON.parse(String(summary.metadata))).toMatchObject({ status: 'SHIPPED', updated: 2 })
  })

  it('bulk refuses money/cancel statuses and oversize batches', async () => {
    asAdmin()
    const o = await order()
    for (const status of ['CANCELLED', 'REFUNDED', 'PAID']) {
      const r = await bulkPOST(req('http://localhost/x', { method: 'POST', body: { ids: [o.id], status } }))
      expect(r.status).toBe(400)
    }
    const many = Array.from({ length: 101 }, (_, i) => `zzid${i}xxxx`)
    expect((await bulkPOST(req('http://localhost/x', { method: 'POST', body: { ids: many, status: 'SHIPPED' } }))).status).toBe(400)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PENDING')
  })

  it('packing slips: one per order, ship-to + quantities, no prices, everything escaped', async () => {
    asAdmin()
    const u = await makeUser({ tag: 'slip' })
    const addr = await prisma.address.create({
      data: { userId: u.id, name: '<script>alert(1)</script> Lab', line1: '1 Test St', city: 'Phoenix', state: 'AZ', zip: '85001' },
    })
    const a = await order({ userId: u.id, shippingAddressId: addr.id, trackingNumber: '1Z999' })
    const b = await order()
    const res = await slipsGET(req(`http://localhost/api/admin/orders/packing-slips?ids=${a.id},${b.id}`))
    expect(res.headers.get('content-type')).toContain('text/html')
    const html = await res.text()
    expect(html.match(/class="slip"/g)).toHaveLength(2)
    expect(html.indexOf(a.orderNumber)).toBeLessThan(html.indexOf(b.orderNumber)) // order kept
    expect(html).toContain('Phoenix, AZ 85001')
    expect(html).toContain('1Z999')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Lab')
    expect(html).not.toContain('<script>alert(1)')
    expect(html).not.toMatch(/\$\d/) // no prices on a slip
    expect(html).toContain('For research use only')
    expect(await prisma.auditLog.count({ where: { action: 'order.packing_slip', entityId: null, userId: admin.id } })).toBeGreaterThan(0)
  })
})
