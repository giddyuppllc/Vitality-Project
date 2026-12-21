import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { adminPageAccess, can, visibleAdminLinks } from '@/lib/admin/permissions'
import { PATCH as orderPATCH, GET as orderGET } from '@/app/api/admin/orders/[id]/route'
import { POST as bulkPOST } from '@/app/api/admin/orders/bulk/route'
import { GET as exportGET } from '@/app/api/admin/orders/export/route'
import { GET as slipsGET } from '@/app/api/admin/orders/packing-slips/route'
import { POST as markPaidPOST } from '@/app/api/admin/orders/[id]/mark-paid/route'
import { POST as refundPOST } from '@/app/api/admin/orders/[id]/refund/route'
import { PATCH as fulfilmentPATCH } from '@/app/api/admin/fulfillments/[id]/route'
import { GET as settingsGET } from '@/app/api/admin/settings/route'
import { GET as salesGET } from '@/app/api/admin/reports/sales/route'
import { GET as customersExportGET } from '@/app/api/admin/customers/export/route'
import { GET as staffGET, POST as staffPOST } from '@/app/api/admin/staff/route'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('FULFILMENT staff role', () => {
  let admin: { id: string; email: string }
  let packer: { id: string; email: string }
  let product: { id: string }
  const asPacker = () => setSession({ ...packer, role: 'FULFILMENT' })
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

  async function order(over: Record<string, unknown> = {}) {
    const u = uniq()
    return prisma.order.create({
      data: {
        orderNumber: `ZZ-STAFF-${u}`,
        email: `zz-staff-${u}@example.invalid`,
        subtotal: 4500,
        total: 4500,
        items: { create: [{ productId: product.id, name: 'ZZ Staff 10 mg', price: 4500, quantity: 1, total: 4500 }] },
        ...over,
      },
    })
  }

  beforeAll(async () => {
    admin = await makeUser({ tag: 'staff-admin', role: 'ADMIN' })
    const p = await makeUser({ tag: 'staff-packer' })
    await prisma.user.update({ where: { id: p.id }, data: { role: 'FULFILMENT' } })
    packer = p
    product = await prisma.product.create({ data: { name: `ZZ staff ${uniq()}`, slug: `zz-staff-${uniq()}`, description: 'x', price: 4500 } })
  })

  it('permission table: shipping yes, everything else no', () => {
    expect(can('FULFILMENT', 'orders.ship')).toBe(true)
    expect(can('FULFILMENT', 'fulfillments.manage')).toBe(true)
    expect(can('CUSTOMER', 'orders.view')).toBe(false)
    expect(can('ADMIN', 'orders.export')).toBe(true)
    expect(adminPageAccess('FULFILMENT', '/admin/orders')).toBe('ok')
    expect(adminPageAccess('FULFILMENT', '/admin/orders/abc')).toBe('ok')
    expect(adminPageAccess('FULFILMENT', '/admin/fulfillments/abc')).toBe('ok')
    expect(adminPageAccess('FULFILMENT', '/admin')).toBe('home')
    expect(adminPageAccess('FULFILMENT', '/admin/settings')).toBe('home')
    expect(adminPageAccess('FULFILMENT', '/admin/orders-evil')).toBe('home')
    expect(adminPageAccess('FULFILMENT', '/admin/customers/x')).toBe('home')
    expect(adminPageAccess('CUSTOMER', '/admin/orders')).toBe('login')
    expect(adminPageAccess(undefined, '/admin')).toBe('login')
    expect(adminPageAccess('ADMIN', '/admin/settings')).toBe('ok')
    expect(visibleAdminLinks('FULFILMENT')).toEqual(['/admin/orders', '/admin/fulfillments'])
    expect(visibleAdminLinks('ADMIN')).toBeNull()
  })

  it('is refused on owner-only routes', async () => {
    asPacker()
    const o = await order()
    const checks: Array<[string, Promise<Response>]> = [
      ['settings', settingsGET()],
      ['sales report', salesGET(req('http://localhost/api/admin/reports/sales'))],
      ['customers export', customersExportGET()],
      ['mark paid', markPaidPOST(req(`http://localhost/api/admin/orders/${o.id}/mark-paid`, { method: 'POST', body: {} }), params({ id: o.id }))],
      ['refund', refundPOST(req(`http://localhost/x`, { method: 'POST', body: { amount: 100, reason: 'x', refundMethod: 'store_credit' } }), params({ id: o.id }))],
      ['staff list', staffGET()],
      ['staff change', staffPOST(req('http://localhost/x', { method: 'POST', body: { email: packer.email, role: 'ADMIN' } }))],
    ]
    for (const [label, p] of checks) {
      const res = await (p as Promise<Response>)
      expect([401, 403], `${label} -> ${res.status}`).toContain(res.status)
    }
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).paymentStatus).toBe('UNPAID')
    expect((await prisma.user.findUniqueOrThrow({ where: { id: packer.id } })).role).toBe('FULFILMENT')
  })

  it('can read orders, print slips, export CSV, set tracking + shipping statuses', async () => {
    asPacker()
    const o = await order({ paymentStatus: 'PAID' })
    expect((await orderGET(req('http://localhost/x'), params({ id: o.id }))).status).toBe(200)
    expect((await slipsGET(req(`http://localhost/api/admin/orders/packing-slips?ids=${o.id}`))).status).toBe(200)
    const csv = await exportGET(req(`http://localhost/api/admin/orders/export?ids=${o.id}`))
    expect(csv.status).toBe(200)
    expect(await csv.text()).toContain(o.orderNumber)

    const ship = await orderPATCH(
      req('http://localhost/x', { method: 'PATCH', body: { trackingNumber: 'ZZTRACK1', trackingUrl: 'https://example.invalid/t', status: 'SHIPPED' } }),
      params({ id: o.id }),
    )
    expect(ship.status).toBe(200)
    const after = await prisma.order.findUniqueOrThrow({ where: { id: o.id } })
    expect(after).toMatchObject({ status: 'SHIPPED', trackingNumber: 'ZZTRACK1' })
    expect(await prisma.auditLog.count({ where: { entityId: o.id, userId: packer.id, action: 'order.status.shipped' } })).toBe(1)

    const o2 = await order({ paymentStatus: 'PAID' })
    const bulk = await bulkPOST(req('http://localhost/x', { method: 'POST', body: { ids: [o2.id], status: 'DELIVERED' } }))
    expect(bulk.status).toBe(200)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o2.id } })).status).toBe('DELIVERED')
  })

  it('cannot mark paid, cancel, refund or edit notes through the order update', async () => {
    asPacker()
    const o = await order()
    for (const body of [{ paymentStatus: 'PAID' }, { status: 'CANCELLED' }, { status: 'REFUNDED' }, { notes: 'zz' }, { status: 'PENDING' }]) {
      const r = await orderPATCH(req('http://localhost/x', { method: 'PATCH', body }), params({ id: o.id }))
      expect(r.status, JSON.stringify(body)).toBe(403)
    }
    const row = await prisma.order.findUniqueOrThrow({ where: { id: o.id } })
    expect(row).toMatchObject({ status: 'PENDING', paymentStatus: 'UNPAID', notes: null })
  })

  it('cannot cancel a fulfilment (but the route lets them in)', async () => {
    asPacker()
    const r = await fulfilmentPATCH(req('http://localhost/x', { method: 'PATCH', body: { status: 'CANCELLED' } }), params({ id: 'zz-missing' }))
    expect(r.status).toBe(403)
    const r2 = await fulfilmentPATCH(req('http://localhost/x', { method: 'PATCH', body: { status: 'PROCESSING' } }), params({ id: 'zz-missing' }))
    expect(r2.status).toBe(404)
  })

  it('admins manage roles: audit-logged, never their own, unknown email is 404', async () => {
    asAdmin()
    const target = await makeUser({ tag: 'staff-target' })
    const up = await staffPOST(req('http://localhost/x', { method: 'POST', body: { email: target.email.toUpperCase(), role: 'FULFILMENT' } }))
    expect(up.status).toBe(200)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).role).toBe('FULFILMENT')
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'staff.role_change', entityId: target.id } })
    expect(JSON.parse(String(log.metadata))).toMatchObject({ from: 'CUSTOMER', to: 'FULFILMENT' })

    const list = await (await staffGET()).json()
    expect(list.staff.map((s: { id: string }) => s.id)).toContain(target.id)

    const down = await staffPOST(req('http://localhost/x', { method: 'POST', body: { email: target.email, role: 'CUSTOMER' } }))
    expect(down.status).toBe(200)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).role).toBe('CUSTOMER')

    const self = await staffPOST(req('http://localhost/x', { method: 'POST', body: { email: admin.email, role: 'CUSTOMER' } }))
    expect(self.status).toBe(409)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBe('ADMIN')

    const none = await staffPOST(req('http://localhost/x', { method: 'POST', body: { email: 'zz-nobody-staff@example.invalid', role: 'ADMIN' } }))
    expect(none.status).toBe(404)
    const bad = await staffPOST(req('http://localhost/x', { method: 'POST', body: { email: target.email, role: 'AFFILIATE' } }))
    expect(bad.status).toBe(400)
  })
})
