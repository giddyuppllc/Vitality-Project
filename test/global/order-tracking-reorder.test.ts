import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as trackPOST } from '@/app/api/orders/track/route'
import { lookupOrder } from '@/lib/order-tracking'
import { reorderLines } from '@/lib/reorder'
import { makeUser, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('public order tracking + buy again', () => {
  let product: { id: string }
  let sizeA: { id: string }
  beforeAll(async () => {
    product = await prisma.product.create({ data: { name: `ZZ Track ${uniq()}`, slug: `zz-track-${uniq()}`, description: 'x', price: 3000, status: 'ACTIVE' } })
    sizeA = await prisma.productVariant.create({ data: { productId: product.id, name: '10 mg', price: 3000 } })
    await prisma.productVariant.create({ data: { productId: product.id, name: '20 mg', price: 5000 } })
  })

  async function order(over: Record<string, unknown> = {}) {
    const u = uniq()
    return prisma.order.create({
      data: {
        orderNumber: `VP-ZZ${u.toUpperCase()}`,
        email: `Zz-Track-${u}@Example.invalid`,
        subtotal: 3000,
        total: 3000,
        items: { create: [{ productId: product.id, variantId: sizeA.id, name: 'ZZ Track 10 mg', price: 3000, quantity: 1, total: 3000 }] },
        ...over,
      },
    })
  }

  it('finds an order only when number AND email match (case-insensitive), with the same answer otherwise', async () => {
    setSession(null)
    const o = await order({ paymentStatus: 'PAID', status: 'SHIPPED', trackingNumber: '1ZZZ', trackingUrl: 'javascript:alert(1)' })
    const ok = await trackPOST(req('http://localhost/api/orders/track', { method: 'POST', body: { orderNumber: `#${o.orderNumber.toLowerCase()}`, email: `  ${o.email.toUpperCase()} ` } }))
    expect(ok.status).toBe(200)
    const { order: t } = await ok.json()
    expect(t.orderNumber).toBe(o.orderNumber)
    expect(t.steps.map((s: { done: boolean }) => s.done)).toEqual([true, true, true, false])
    expect(t.trackingNumber).toBe('1ZZZ')
    expect(t.trackingUrl).toBeNull() // non-http link dropped
    expect(JSON.stringify(t)).not.toMatch(/line1|userId|notes/)

    const wrongEmail = await trackPOST(req('http://localhost/x', { method: 'POST', body: { orderNumber: o.orderNumber, email: 'someone-else@example.invalid' } }))
    const noOrder = await trackPOST(req('http://localhost/x', { method: 'POST', body: { orderNumber: 'VP-NOPE', email: o.email } }))
    expect(wrongEmail.status).toBe(404)
    expect(noOrder.status).toBe(404)
    expect((await wrongEmail.json()).error).toBe((await noOrder.json()).error)
  })

  it('flags an unpaid order as awaiting payment', async () => {
    const o = await order()
    const t = await lookupOrder(o.orderNumber, o.email)
    expect(t?.awaitingPayment).toBe(true)
    expect(t?.steps[1].done).toBe(false)
  })

  it('rate limits lookups per IP', async () => {
    const headers = { 'x-forwarded-for': '10.250.250.250' }
    let last = 200
    for (let i = 0; i < 11; i++) {
      last = (await trackPOST(req('http://localhost/x', { method: 'POST', body: { orderNumber: 'VP-X', email: 'x@example.invalid' }, headers }))).status
    }
    expect(last).toBe(429)
  })

  it('buy again: refs only, merges duplicates, skips archived products and removed sizes', async () => {
    const archived = await prisma.product.create({ data: { name: 'ZZ Gone', slug: `zz-gone-${uniq()}`, description: 'x', price: 100, status: 'ARCHIVED' } })
    const { lines, skipped } = await reorderLines([
      { productId: product.id, variantId: sizeA.id, name: 'ZZ Track 10 mg', quantity: 2 },
      { productId: product.id, variantId: sizeA.id, name: 'ZZ Track 10 mg', quantity: 1 },
      { productId: product.id, variantId: 'zz-removed-size', name: 'ZZ Track 50 mg', quantity: 1 },
      { productId: archived.id, variantId: null, name: 'ZZ Gone', quantity: 1 },
    ])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ productId: product.id, variantId: sizeA.id, quantity: 3 })
    expect(lines[0]).not.toHaveProperty('price')
    expect(lines[0].name).toContain('10 mg')
    expect(skipped).toEqual(['ZZ Track 50 mg', 'ZZ Gone'])
  })

  it('account order page still renders for its owner', async () => {
    const u = await makeUser({ tag: 'reorder-owner' })
    const o = await order({ userId: u.id })
    setSession(u)
    const { default: Page } = await import('@/app/(store)/account/orders/[id]/page')
    const el = await Page({ params: Promise.resolve({ id: o.id }) })
    expect(el).toBeTruthy()
  })
})
