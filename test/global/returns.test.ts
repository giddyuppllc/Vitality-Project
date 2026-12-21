import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { invalidateSiteSettings, resolveSiteConfig } from '@/lib/site-settings'
import { returnBlocker } from '@/lib/returns'
import { POST as requestPOST } from '@/app/api/account/returns/route'
import { PATCH as returnPATCH } from '@/app/api/admin/returns/[id]/route'
import { GET as returnsCsvGET } from '@/app/api/admin/returns/route'
import { POST as settingsPOST } from '@/app/api/admin/settings/route'
import { parseCsv } from '@/lib/csv'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const sentTo = (to: string, subject?: RegExp) =>
  vi.mocked(sendEmail).mock.calls.filter((c) => c[0].to === to && (!subject || subject.test(String(c[0].subject))))

describe('return requests (RMA)', () => {
  let admin: { id: string; email: string }
  let buyer: { id: string; email: string }
  let product: { id: string }
  let variant: { id: string }

  async function paidOrder(over: Record<string, unknown> = {}) {
    const u = uniq()
    return prisma.order.create({
      data: {
        orderNumber: `ZZ-RMA-${u}`,
        email: buyer.email,
        userId: buyer.id,
        subtotal: 9000,
        total: 9000,
        paymentStatus: 'PAID',
        status: 'DELIVERED',
        items: { create: [{ productId: product.id, variantId: variant.id, name: 'ZZ RMA 10 mg', price: 4500, quantity: 2, total: 9000 }] },
        ...over,
      },
      include: { items: true },
    })
  }
  const ask = (orderId: string, itemId: string, quantity: number, reason = 'DAMAGED', note = 'zz box crushed') =>
    requestPOST(req('http://localhost/api/account/returns', { method: 'POST', body: { orderId, reason, note, items: [{ orderItemId: itemId, quantity }] } }))
  const act = (id: string, body: Record<string, unknown>) => returnPATCH(req('http://localhost/x', { method: 'PATCH', body }), params({ id }))
  const setReturns = async (on: boolean, days?: number) => {
    setSession({ ...admin, role: 'ADMIN' })
    const r = await settingsPOST(req('http://localhost/api/admin/settings', { method: 'POST', body: { returnsEnabled: on ? 'true' : '', ...(days ? { returnWindowDays: String(days) } : {}) } }))
    expect(r.status).toBe(200)
    await invalidateSiteSettings()
  }

  beforeAll(async () => {
    admin = await makeUser({ tag: 'rma-admin', role: 'ADMIN' })
    buyer = await makeUser({ tag: 'rma-buyer' })
    product = await prisma.product.create({ data: { name: `ZZ RMA ${uniq()}`, slug: `zz-rma-${uniq()}`, description: 'x', price: 4500 } })
    variant = await prisma.productVariant.create({ data: { productId: product.id, name: '10 mg', price: 4500, inventory: 3 } })
  })
  afterAll(async () => {
    await prisma.siteSetting.deleteMany({ where: { key: { in: ['returnsEnabled', 'returnWindowDays'] } } })
    await invalidateSiteSettings()
  })

  it('is OFF by default (published policy: all sales final) with a 30-day window', async () => {
    const cfg = resolveSiteConfig({})
    expect(cfg.returnsEnabled).toBe(false)
    expect(cfg.returnWindowDays).toBe(30)
    const o = await paidOrder()
    setSession({ ...buyer, role: 'CUSTOMER' })
    const r = await ask(o.id, o.items[0].id, 1)
    expect(r.status).toBe(403)
    expect(await prisma.returnRequest.count({ where: { orderId: o.id } })).toBe(0)
  })

  it('eligibility rules: paid, not an invoice, inside the window, one open request', () => {
    const cfg = { returnsEnabled: true, returnWindowDays: 30 }
    const base = { id: 'x', createdAt: new Date(), status: 'DELIVERED', paymentStatus: 'PAID', notes: null }
    expect(returnBlocker(base, cfg, 0)).toBeNull()
    expect(returnBlocker({ ...base, paymentStatus: 'UNPAID' }, cfg, 0)).toMatch(/paid/)
    expect(returnBlocker({ ...base, notes: 'MEMBERSHIP:a:GOLD' }, cfg, 0)).toMatch(/invoice/)
    expect(returnBlocker({ ...base, createdAt: new Date(Date.now() - 31 * 86_400_000) }, cfg, 0)).toMatch(/30 days/)
    expect(returnBlocker(base, cfg, 1)).toMatch(/already/)
    expect(returnBlocker({ ...base, status: 'CANCELLED' }, cfg, 0)).toMatch(/cancelled/)
  })

  it('full flow: request → owner alerted → approve (email) → receive + restock (email) → refunded only after a real refund', async () => {
    await setReturns(true, 30)
    const o = await paidOrder()
    setSession({ ...buyer, role: 'CUSTOMER' })
    expect((await ask(o.id, o.items[0].id, 3)).status).toBe(400) // more than bought
    expect((await ask(o.id, 'zz-not-on-order', 1)).status).toBe(400)
    const created = await ask(o.id, o.items[0].id, 2)
    expect(created.status).toBe(201)
    const { id } = await created.json()
    expect((await ask(o.id, o.items[0].id, 1)).status).toBe(409) // one open request at a time

    const other = await makeUser({ tag: 'rma-other' })
    setSession({ ...other, role: 'CUSTOMER' })
    expect((await ask(o.id, o.items[0].id, 1)).status).toBe(404) // not their order

    await vi.waitFor(async () => expect(await prisma.adminNotification.count({ where: { entityId: id } })).toBeGreaterThan(0))

    // customers can't act on it
    setSession({ ...buyer, role: 'CUSTOMER' })
    expect((await act(id, { action: 'approve' })).status).toBe(401)

    setSession({ ...admin, role: 'ADMIN' })
    expect((await act(id, { action: 'receive' })).status).toBe(409) // must approve first
    expect((await act(id, { action: 'approve', adminNote: 'zz send to the lab address' })).status).toBe(200)
    await vi.waitFor(() => expect(sentTo(buyer.email, /approved/)).toHaveLength(1))
    expect(String(sentTo(buyer.email, /approved/)[0][0].html)).toContain('zz send to the lab address')

    const before = (await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).inventory
    expect((await act(id, { action: 'receive', restock: true })).status).toBe(200)
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).inventory).toBe(before + 2)
    // The stock ledger records the return.
    const mv = await prisma.stockMovement.findFirstOrThrow({ where: { variantId: variant.id, reason: 'RETURN' } })
    expect(mv).toMatchObject({ delta: 2, resultingLevel: before + 2, orderId: o.id })
    await vi.waitFor(() => expect(sentTo(buyer.email, /received/)).toHaveLength(1))

    expect((await act(id, { action: 'refunded' })).status).toBe(409) // no refund recorded yet
    await prisma.refund.create({ data: { orderId: o.id, amount: 9000, method: 'MANUAL', status: 'PROCESSED' } })
    expect((await act(id, { action: 'refunded' })).status).toBe(200)
    const row = await prisma.returnRequest.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ status: 'REFUNDED', restocked: true, adminNote: 'zz send to the lab address' })
    expect(await prisma.auditLog.count({ where: { entityType: 'ReturnRequest', entityId: id } })).toBe(3)

    const csv = parseCsv(await (await returnsCsvGET(req(`http://localhost/api/admin/returns?status=all&q=${o.orderNumber}`))).text())
    expect(csv).toEqual([expect.objectContaining({ order_number: o.orderNumber, status: 'REFUNDED', units: '2', restocked: 'yes' })])
  })

  it('reject emails the customer and frees the order for a new request; window applies', async () => {
    await setReturns(true, 30)
    buyer = await makeUser({ tag: 'rma-buyer2' }) // fresh rate-limit bucket
    const o = await paidOrder()
    setSession({ ...buyer, role: 'CUSTOMER' })
    const { id } = await (await ask(o.id, o.items[0].id, 1, 'NO_LONGER_NEEDED', '')).json()
    setSession({ ...admin, role: 'ADMIN' })
    expect((await act(id, { action: 'reject', adminNote: 'zz opened vials cannot be returned' })).status).toBe(200)
    await vi.waitFor(() => expect(sentTo(buyer.email, /About your return/).length).toBeGreaterThan(0))
    expect((await act(id, { action: 'approve' })).status).toBe(409)

    setSession({ ...buyer, role: 'CUSTOMER' })
    expect((await ask(o.id, o.items[0].id, 2, 'OTHER', '')).status).toBe(400) // OTHER needs details
    expect((await ask(o.id, o.items[0].id, 2)).status).toBe(201)

    const old = await paidOrder({ createdAt: new Date(Date.now() - 40 * 86_400_000) })
    expect((await ask(old.id, old.items[0].id, 1)).status).toBe(409)
  })

  it('a customer is rate-limited', async () => {
    await setReturns(true, 30)
    buyer = await makeUser({ tag: 'rma-buyer3' })
    setSession({ ...buyer, role: 'CUSTOMER' })
    const statuses: number[] = []
    for (let i = 0; i < 11; i++) statuses.push((await ask('zz-missing', 'zz-missing', 1)).status)
    expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true)
    expect(statuses[10]).toBe(429)
  })
})
