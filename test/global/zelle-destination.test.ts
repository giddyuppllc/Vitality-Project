import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { prisma } from '@/lib/prisma'
import { POST as zellePOST } from '@/app/api/checkout-zelle/route'
import ConfirmationPage from '@/app/(store)/checkout/confirmation/page'
import { getZelleIdentity } from '@/lib/zelle'
import { makeUser, req, setSession } from '../helpers'

/**
 * The Zelle destination comes from one place (lib/zelle): phone first, then
 * the Zelle tag/email. The confirmation page and the checkout response agree,
 * a Zelle tag (not an email) is accepted, and nothing falls back to a
 * hardcoded personal address. Fake fixtures, throwaway DB only.
 */
const KEYS = ['zelleEmail', 'zellePhone', 'zelleDisplayName'] as const
const ADDRESS = { name: 'ZZ Test', line1: '1 Test St', city: 'Testville', state: 'AZ', zip: '85001', country: 'US' }
let saved: { key: string; value: string }[] = []

async function setZelle(values: Partial<Record<(typeof KEYS)[number], string>>) {
  await prisma.siteSetting.deleteMany({ where: { key: { in: [...KEYS] } } })
  for (const [key, value] of Object.entries(values)) await prisma.siteSetting.create({ data: { key, value } })
}

beforeAll(async () => {
  saved = (await prisma.siteSetting.findMany({ where: { key: { in: [...KEYS] } } })).map((r) => ({ key: r.key, value: r.value }))
})
afterAll(async () => {
  await prisma.siteSetting.deleteMany({ where: { key: { in: [...KEYS] } } })
  for (const r of saved) await prisma.siteSetting.create({ data: r })
})

describe('Zelle destination', () => {
  it('tag + phone: phone first, tag second, on the page and in the checkout response', async () => {
    await setZelle({ zelleEmail: 'zztesttag', zellePhone: '+1 555 000 1111', zelleDisplayName: 'ZZ Test LLC' })
    expect(await getZelleIdentity()).toMatchObject({ primary: '+1 555 000 1111', altHandle: 'zztesttag' })

    const u = await makeUser({ tag: 'zelle-dest' })
    const p = await prisma.product.create({
      data: {
        name: 'ZZ-TEST zelle fixture',
        description: 'Test fixture (throwaway DB only)',
        slug: `zz-test-zelle-${Date.now()}`,
        price: 4000,
        status: 'ACTIVE',
        variants: { create: [{ name: '10 mg', price: 4000, inventory: 5 }] },
      },
      include: { variants: true },
    })
    setSession(u)
    const r = await zellePOST(req('/api/checkout-zelle', { body: { items: [{ productId: p.id, variantId: p.variants[0].id, quantity: 1 }], email: u.email, shippingAddress: ADDRESS } }))
    const body = await r.json()
    expect(r.status, JSON.stringify(body)).toBe(200)
    expect(JSON.stringify(body)).not.toContain('giddyupp')

    const html = renderToStaticMarkup(await ConfirmationPage({ searchParams: Promise.resolve({ orderId: body.orderId }) }))
    const phoneAt = html.indexOf('+1 555 000 1111')
    const tagAt = html.indexOf('zztesttag')
    expect(phoneAt).toBeGreaterThan(-1)
    expect(tagAt).toBeGreaterThan(phoneAt)
    expect(html).not.toContain('giddyupp')
  })

  it('blank settings never fall back to a hardcoded address', async () => {
    await setZelle({})
    expect((await getZelleIdentity()).primary).toBe('')
  })
})
