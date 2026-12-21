import { afterAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as zellePOST } from '@/app/api/checkout-zelle/route'
import { POST as discountPOST } from '@/app/api/cart/discount/route'
import { computeCartTotal } from '@/lib/pricing'
import { makeUser, req, setSession } from '../helpers'

/** Saved addresses at checkout + the discount code Apply preview. Fake fixtures only. */

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const ADDRESS = { name: 'ZZ Test', line1: '1 Test St', city: 'Testville', state: 'AZ', zip: '85001', country: 'US' }

async function product(price = 5000) {
  return prisma.product.create({
    data: { name: `ZZ Shop ${uniq()}`, description: 'fixture', slug: `zz-shop-${uniq()}`, price, status: 'ACTIVE', trackInventory: false },
  })
}

async function place(user: { id: string; email: string } | null, body: Record<string, unknown>) {
  setSession(user)
  const res = await zellePOST(req('/api/checkout-zelle', { body: { email: user?.email ?? 'zz-guest@example.invalid', ...body } }))
  return { res, body: await res.json() }
}


// The DB is shared by every test file: take this file's fixtures off sale
// afterwards so count-limited public listings elsewhere aren't crowded out.
afterAll(async () => {
  await prisma.product.updateMany({ where: { slug: { startsWith: 'zz-shop-' } }, data: { status: 'ARCHIVED' } })
})

describe('checkout: saved addresses', () => {
  it('ships to the shopper’s own saved address by id, using the stored fields', async () => {
    const p = await product()
    const u = await makeUser({ tag: 'addr-own' })
    const a = await prisma.address.create({ data: { userId: u.id, name: 'ZZ Saved', line1: '9 Saved Rd', city: 'Mesa', state: 'AZ', zip: '85201', isDefault: true } })
    const { res, body } = await place(u, { items: [{ productId: p.id, quantity: 1 }], addressId: a.id })
    expect(res.status).toBe(200)
    const order = await prisma.order.findUnique({ where: { id: body.orderId } })
    expect(order?.shippingAddressId).toBe(a.id)
    // No duplicate address was created.
    expect(await prisma.address.count({ where: { userId: u.id } })).toBe(1)
  })

  it('refuses another user’s address id, and any id from a guest', async () => {
    const p = await product()
    const owner = await makeUser({ tag: 'addr-owner' })
    const other = await makeUser({ tag: 'addr-other' })
    const a = await prisma.address.create({ data: { userId: owner.id, name: 'ZZ Owner', line1: '1 Private Ln', city: 'Tempe', state: 'AZ', zip: '85281' } })

    const stolen = await place(other, { items: [{ productId: p.id, quantity: 1 }], addressId: a.id })
    expect(stolen.res.status).toBe(400)
    expect(JSON.stringify(stolen.body)).not.toContain('Private Ln')

    const guest = await place(null, { items: [{ productId: p.id, quantity: 1 }], addressId: a.id })
    expect(guest.res.status).toBe(400)
    expect(await prisma.order.count({ where: { shippingAddressId: a.id } })).toBe(0)
  })

  it('needs an address one way or the other', async () => {
    const p = await product()
    const u = await makeUser({ tag: 'addr-none' })
    const { res } = await place(u, { items: [{ productId: p.id, quantity: 1 }] })
    expect(res.status).toBe(400)
  })

  it('saves a new address by default (first one becomes default) but not when the shopper opts out', async () => {
    const p = await product()
    const u = await makeUser({ tag: 'addr-save' })
    const saved = await place(u, { items: [{ productId: p.id, quantity: 1 }], shippingAddress: ADDRESS })
    expect(saved.res.status).toBe(200)
    const book = await prisma.address.findMany({ where: { userId: u.id } })
    expect(book).toHaveLength(1)
    expect(book[0].isDefault).toBe(true)

    const once = await place(u, {
      items: [{ productId: p.id, quantity: 1 }],
      shippingAddress: { ...ADDRESS, line1: '77 Just Once Ave' },
      saveAddress: false,
    })
    expect(once.res.status).toBe(200)
    expect(await prisma.address.count({ where: { userId: u.id } })).toBe(1)
    const order = await prisma.order.findUnique({ where: { id: once.body.orderId }, include: { shippingAddress: true } })
    expect(order?.shippingAddress?.line1).toBe('77 Just Once Ave')
    expect(order?.shippingAddress?.userId).not.toBe(u.id)
  })

  it('guests still check out with a typed address', async () => {
    const p = await product()
    const { res, body } = await place(null, { items: [{ productId: p.id, quantity: 1 }], shippingAddress: ADDRESS })
    expect(res.status).toBe(200)
    const order = await prisma.order.findUnique({ where: { id: body.orderId } })
    expect(order?.userId).toBeNull()
    expect(order?.shippingAddressId).toBeTruthy()
  })
})

describe('discount code preview (Apply)', () => {
  async function preview(user: { id: string; email: string } | null, code: string, items: unknown[]) {
    setSession(user)
    const res = await discountPOST(req('/api/cart/discount', { body: { code, items } }))
    return { status: res.status, body: await res.json() }
  }

  it('shows exactly the discount the order is then charged', async () => {
    const p = await product(8000)
    const code = `ZZPCT${uniq().toUpperCase()}`
    await prisma.discountCode.create({ data: { code, type: 'PERCENTAGE', value: 15 } })
    const u = await makeUser({ tag: 'disc-match' })
    const items = [{ productId: p.id, quantity: 2 }]

    const { status, body } = await preview(u, code.toLowerCase(), items)
    expect(status).toBe(200)
    expect(body.status).toBe('applied')
    expect(body.code).toBe(code)
    const priced = await computeCartTotal(items, { userId: u.id })
    const before = priced.subtotal - priced.totalDiscount
    expect(body.totalBeforeCents).toBe(before)
    expect(body.amountCents).toBe(Math.round(before * 0.15))
    expect(body.totalAfterCents).toBe(before - body.amountCents)

    // Preview claims nothing.
    expect((await prisma.discountCode.findUnique({ where: { code } }))?.usedCount).toBe(0)

    const placed = await place(u, { items, shippingAddress: ADDRESS, discountCode: code })
    expect(placed.res.status).toBe(200)
    const order = await prisma.order.findUnique({ where: { id: placed.body.orderId } })
    expect(order?.discount).toBe(priced.totalDiscount + body.amountCents)
  })

  it('explains why a code does not apply', async () => {
    const p = await product(2000)
    const min = `ZZMIN${uniq().toUpperCase()}`
    const expired = `ZZEXP${uniq().toUpperCase()}`
    await prisma.discountCode.create({ data: { code: min, type: 'FIXED', value: 500, minOrder: 10_000 } })
    await prisma.discountCode.create({ data: { code: expired, type: 'FIXED', value: 500, expiresAt: new Date(Date.now() - 86_400_000) } })
    const items = [{ productId: p.id, quantity: 1 }]

    const a = await preview(null, min, items)
    expect(a.body.status).toBe('invalid')
    expect(a.body.reason).toMatch(/at least \$100\.00/)
    const b = await preview(null, expired, items)
    expect(b.body).toMatchObject({ status: 'invalid', reason: 'Code has expired' })
    const c = await preview(null, `ZZNOPE${uniq()}`, items)
    expect(c.body.status).toBe('invalid')
  })

  it('recognises a live affiliate code as a referral (no money off)', async () => {
    const p = await product()
    const aff = await makeUser({ tag: 'disc-aff' })
    const code = `ZZAFF${uniq().toUpperCase()}`
    await prisma.affiliate.create({ data: { userId: aff.id, code, status: 'ACTIVE' } })
    const { body } = await preview(null, code, [{ productId: p.id, quantity: 1 }])
    expect(body).toEqual({ status: 'referral', code })
  })

  it('free-shipping codes say so instead of taking cash off', async () => {
    const p = await product()
    const code = `ZZSHIP${uniq().toUpperCase()}`
    await prisma.discountCode.create({ data: { code, type: 'FREE_SHIPPING', value: 0 } })
    const { body } = await preview(null, code, [{ productId: p.id, quantity: 1 }])
    expect(body).toMatchObject({ status: 'applied', amountCents: 0, freeShipping: true })
  })

  it('validates input and rate limits per IP', async () => {
    setSession(null)
    expect((await discountPOST(req('/x', { body: { code: '', items: [] } }))).status).toBe(400)
    const headers = { 'x-forwarded-for': '10.251.251.251' }
    let last = 200
    for (let i = 0; i < 21; i++) {
      last = (await discountPOST(req('/x', { body: { code: 'X', items: [{ productId: 'zz', quantity: 1 }] }, headers }))).status
    }
    expect(last).toBe(429)
  })
})
