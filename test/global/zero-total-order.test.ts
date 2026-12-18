import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { prisma } from '@/lib/prisma'
import { POST as zellePOST } from '@/app/api/checkout-zelle/route'
import ConfirmationPage from '@/app/(store)/checkout/confirmation/page'
import { makeUser, req, setSession } from '../helpers'

/**
 * A $0 order (member credit covers everything) is PAID the moment it is
 * placed — paymentMethod "member-credit" — and goes through the same paid
 * pipeline as an admin "mark paid": never left UNPAID looking like a Zelle
 * order that owes $0.00. Fake fixtures, throwaway DB only.
 */
const ADDRESS = { name: 'ZZ Test', line1: '1 Test St', city: 'Testville', state: 'AZ', zip: '85001', country: 'US' }

async function product(priceCents: number) {
  return prisma.product.create({
    data: {
      name: 'ZZ-TEST zero fixture',
      description: 'Test fixture (throwaway DB only)',
      slug: `zz-test-zero-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      price: priceCents,
      status: 'ACTIVE',
      variants: { create: [{ name: '10 mg', price: priceCents, inventory: 20 }] },
    },
    include: { variants: true },
  })
}

async function giveCredit(userId: string, cents: number) {
  const c = await prisma.storeCredit.upsert({ where: { userId }, update: { balance: { increment: cents } }, create: { userId, balance: cents } })
  await prisma.storeCreditTxn.create({ data: { creditId: c.id, type: 'ADMIN_GRANT', amount: cents, description: 'ZZ test credit' } })
}

describe('$0 member orders are paid by member credit', () => {
  it('free peptide credit (+ credit for shipping) → PAID, member-credit, in the paid flow', async () => {
    const m = await makeUser({ tag: 'zero-pep', tier: 'PLUS' })
    await prisma.membership.update({ where: { userId: m.id }, data: { freePeptideCreditsThisPeriod: 1, freePeptidesUsedThisPeriod: 0 } })
    await giveCredit(m.id, 100_000) // covers shipping / tax, so the total is $0
    const p = await product(9000)
    setSession(m)
    const r = await zellePOST(req('/api/checkout-zelle', { body: { items: [{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }], email: m.email, shippingAddress: ADDRESS } }))
    const body = await r.json()
    expect(r.status, JSON.stringify(body)).toBe(200)
    expect(body).toMatchObject({ total: 0, paymentMethod: 'member-credit', paymentStatus: 'PAID' })
    const order = await prisma.order.findUniqueOrThrow({ where: { id: body.orderId } })
    expect(order).toMatchObject({ total: 0, paymentStatus: 'PAID', paymentMethod: 'member-credit', status: 'PROCESSING' })
    expect(order.paymentId).toBe(`member_credit_${order.orderNumber}`)
    // The paid pipeline ran: audited, stock taken for the size.
    const audit = await prisma.auditLog.findFirst({ where: { action: 'order.mark_paid', entityId: order.id } })
    expect(JSON.parse(audit!.metadata!)).toMatchObject({ source: 'checkout: $0 member credit', paymentMethod: 'member-credit' })
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: p.variants[0].id } })).inventory).toBe(19)
    expect((await prisma.membership.findUniqueOrThrow({ where: { userId: m.id } })).freePeptidesUsedThisPeriod).toBe(1)

    // The confirmation page never asks for "Zelle $0.00".
    const html = renderToStaticMarkup(await ConfirmationPage({ searchParams: Promise.resolve({ orderId: order.id }) }))
    expect(html).not.toMatch(/send Zelle|Send Zelle/)
    expect(html).toContain('Covered by your member credit')
    expect(html).toContain(order.orderNumber)
  })

  it('an order with something to pay stays an unpaid Zelle order', async () => {
    const u = await makeUser({ tag: 'zero-not' })
    const p = await product(4000)
    setSession(u)
    const r = await zellePOST(req('/api/checkout-zelle', { body: { items: [{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }], email: u.email, shippingAddress: ADDRESS } }))
    const body = await r.json()
    expect(body).toMatchObject({ paymentMethod: 'zelle', paymentStatus: 'UNPAID' })
    const order = await prisma.order.findUniqueOrThrow({ where: { id: body.orderId } })
    expect(order.total).toBeGreaterThan(0)
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: p.variants[0].id } })).inventory).toBe(20)
    const html = renderToStaticMarkup(await ConfirmationPage({ searchParams: Promise.resolve({ orderId: order.id }) }))
    expect(html).toContain('send Zelle to complete')
  })
})
