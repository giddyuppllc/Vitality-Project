import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as zellePOST } from '@/app/api/checkout-zelle/route'
import { makeUser, req, setSession } from '../helpers'

/**
 * BAC water and syringes left the store (ARCHIVED: members find supplies in
 * the VIP clubhouse), but Plus/Premium still get them free on every order.
 */
const ADDRESS = { name: 'ZZ Test', line1: '1 Test St', city: 'Testville', state: 'AZ', zip: '85001', country: 'US' }

async function ensure(slug: string, status: 'ACTIVE' | 'ARCHIVED' | 'DRAFT') {
  return prisma.product.upsert({
    where: { slug },
    update: { status },
    create: { slug, name: `ZZ ${slug}`, description: 'Test fixture', price: 800, status, trackInventory: false },
  })
}

async function order(tier: 'PLUS' | 'CLUB') {
  const u = await makeUser({ tag: `sup-${tier}`, tier })
  const p = await prisma.product.create({
    data: { name: 'ZZ-TEST freebie fixture', description: 'x', slug: `zz-test-fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, price: 5000, status: 'ACTIVE', trackInventory: false },
  })
  setSession(u)
  const res = await zellePOST(req('/api/checkout-zelle', { body: { items: [{ productId: p.id, quantity: 1 }], email: u.email, shippingAddress: ADDRESS } }))
  expect(res.status).toBeLessThan(300)
  const body = await res.json()
  const id = body.orderId ?? body.order?.id ?? body.id
  const o = id
    ? await prisma.order.findUnique({ where: { id }, include: { items: true } })
    : await prisma.order.findFirst({ where: { email: u.email }, include: { items: true }, orderBy: { createdAt: 'desc' } })
  return o!
}

describe('member supplies freebie after the store pull', () => {
  it('archived BAC water + syringes still ship free to Plus members', async () => {
    await ensure('bacteriostatic-water', 'ARCHIVED')
    await ensure('insulin-syringes', 'ARCHIVED')
    const o = await order('PLUS')
    const free = o.items.filter((i) => i.price === 0 && /member freebie/.test(i.name))
    expect(free).toHaveLength(2)
  })

  it('a DRAFT supply is skipped, and Vital (Club) members get the supplies too', async () => {
    await ensure('bacteriostatic-water', 'DRAFT')
    await ensure('insulin-syringes', 'ARCHIVED')
    const plus = await order('PLUS')
    expect(plus.items.filter((i) => /member freebie/.test(i.name))).toHaveLength(1)
    const club = await order('CLUB')
    expect(club.items.filter((i) => /member freebie/.test(i.name))).toHaveLength(1)
  })
})
