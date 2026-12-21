import { beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { GET as alertsGET, POST as alertsPOST } from '@/app/api/stock-alerts/route'
import { POST as cancelPOST } from '@/app/api/stock-alerts/cancel/route'
import { GET as stockGET, POST as stockPOST } from '@/app/api/admin/products/[id]/stock/route'
import { runStockNotifications } from '@/lib/notify/jobs'
import { runRestockAlerts } from '@/lib/restock-signup'
import { listRestockWaiting, waitingSignupCounts } from '@/lib/admin/stock-movements'
import * as T from '@/lib/email-templates'
import { fakeEmail, makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const sent = vi.mocked(sendEmail)
const sentTo = (to: string) => sent.mock.calls.filter((c) => (c[0] as { to: string }).to === to)

describe('back-in-stock "Email me when it\'s back"', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'rs-admin', role: 'ADMIN' })
  })

  async function product(stock: number[]) {
    const u = uniq()
    return prisma.product.create({
      data: {
        name: `ZZ Restock ${u}`,
        slug: `zz-restock-${u}`,
        description: 'x',
        price: 3000,
        status: 'ACTIVE',
        variants: { create: stock.map((n, i) => ({ name: `${(i + 1) * 5} mg`, price: 3000 + i * 100, inventory: n })) },
      },
      include: { variants: { orderBy: { price: 'asc' } } },
    })
  }
  const signup = (body: Record<string, unknown>) => alertsPOST(req('http://localhost/api/stock-alerts', { method: 'POST', body }))

  it('guest signs up on a sold-out size; validation, in-stock and unknown sizes refused; repeat is one row', async () => {
    setSession(null)
    const p = await product([0, 4])
    const [out, inStock] = p.variants
    const email = fakeEmail('rs-guest')
    expect((await signup({ productId: p.id, variantId: out.id, email: 'nope' })).status).toBe(400)
    expect((await signup({ productId: p.id, variantId: inStock.id, email })).status).toBe(409)
    expect((await signup({ productId: p.id, variantId: 'zz-not-a-size', email })).status).toBe(404)
    expect((await signup({ productId: p.id, email })).status).toBe(400) // sized product needs a size
    const r = await signup({ productId: p.id, variantId: out.id, email: email.toUpperCase() })
    expect(r.status).toBe(200)
    expect((await r.json()).status).toBe('created')
    expect((await (await signup({ productId: p.id, variantId: out.id, email })).json()).status).toBe('already')
    const rows = await prisma.restockSignup.findMany({ where: { productId: p.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ email, variantId: out.id, targetId: out.id, userId: null, notifiedAt: null })
    expect(rows[0].token.length).toBeGreaterThanOrEqual(30)

    // A draft / archived product takes no signups.
    await prisma.product.update({ where: { id: p.id }, data: { status: 'DRAFT' } })
    expect((await signup({ productId: p.id, variantId: out.id, email: fakeEmail('rs-g2') })).status).toBe(404)
  })

  it('signed-in shopper: one click with the account email (body email ignored), and GET shows what they wait on', async () => {
    const u = await makeUser({ tag: 'rs-user' })
    setSession(u)
    const p = await product([0])
    const v = p.variants[0]
    expect((await (await alertsGET(req(`http://localhost/api/stock-alerts?productId=${p.id}`))).json()).targets).toEqual([])
    expect((await signup({ productId: p.id, variantId: v.id, email: 'zz-someone-else@example.invalid' })).status).toBe(200)
    const row = await prisma.restockSignup.findFirstOrThrow({ where: { productId: p.id } })
    expect(row).toMatchObject({ email: u.email.toLowerCase(), userId: u.id })
    expect((await (await alertsGET(req(`http://localhost/api/stock-alerts?productId=${p.id}`))).json()).targets).toEqual([v.id])
    setSession(null)
    expect((await (await alertsGET(req(`http://localhost/api/stock-alerts?productId=${p.id}`))).json()).targets).toEqual([])
  })

  it('guests are rate-limited per email address', async () => {
    setSession(null)
    const p = await product([0, 0, 0, 0, 0, 0])
    const email = fakeEmail('rs-flood')
    const codes: number[] = []
    for (const v of p.variants) codes.push((await signup({ productId: p.id, variantId: v.id, email })).status)
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true)
    expect(codes[5]).toBe(429)
  })

  it('restock emails each waiting shopper exactly once, marks them notified, and leaves sold-out sizes waiting', async () => {
    setSession(null)
    const p = await product([0, 0])
    const [a, b] = p.variants
    const ea = fakeEmail('rs-a')
    const eb = fakeEmail('rs-b')
    await signup({ productId: p.id, variantId: a.id, email: ea })
    await signup({ productId: p.id, variantId: b.id, email: eb })
    expect((await waitingSignupCounts([p.id])).get(p.id)).toBe(2)

    // Restock size A through the admin Adjust stock action.
    setSession({ ...admin, role: 'ADMIN' })
    const adj = await stockPOST(req('http://localhost/x', { method: 'POST', body: { variantId: a.id, delta: 6, reason: 'RESTOCK', note: 'Delivery' } }), params({ id: p.id }))
    expect(adj.status).toBe(200)
    const hist = await (await stockGET(req('http://localhost/x'), params({ id: p.id }))).json()
    expect(hist.waiting).toEqual({ [a.id]: 1, [b.id]: 1 })

    await runStockNotifications()
    await runStockNotifications()
    await runRestockAlerts()
    expect(sentTo(ea)).toHaveLength(1)
    const mail = sentTo(ea)[0][0] as { subject: string; html: string }
    expect(mail.subject).toBe(`${p.name} (${a.name}) is back in stock`)
    expect(mail.html).toContain(`/products/${p.slug}`)
    const rowA = await prisma.restockSignup.findFirstOrThrow({ where: { email: ea } })
    expect(rowA.notifiedAt).not.toBeNull()
    expect(mail.html).toContain(`/stock-alerts/cancel/${rowA.token}`)
    expect(sentTo(eb)).toHaveLength(0)
    expect((await prisma.restockSignup.findFirstOrThrow({ where: { email: eb } })).notifiedAt).toBeNull()

    const waiting = await listRestockWaiting()
    expect(waiting.find((w) => w.productId === p.id)).toMatchObject({ sizeName: b.name, waiting: 1, inventory: 0 })

    // Signing up again later (sold out again) re-arms the request: one more email on the next restock.
    await prisma.productVariant.update({ where: { id: a.id }, data: { inventory: 0 } })
    setSession(null)
    expect((await (await signup({ productId: p.id, variantId: a.id, email: ea })).json()).status).toBe('created')
    await prisma.productVariant.update({ where: { id: a.id }, data: { inventory: 2 } })
    await runRestockAlerts()
    await runRestockAlerts()
    expect(sentTo(ea)).toHaveLength(2)
    await prisma.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } })
  })

  it('the cancel link removes a request (POST only) and nothing is sent after', async () => {
    setSession(null)
    const p = await product([0])
    const e = fakeEmail('rs-cancel')
    await signup({ productId: p.id, variantId: p.variants[0].id, email: e })
    const row = await prisma.restockSignup.findFirstOrThrow({ where: { email: e } })
    expect((await cancelPOST(req('http://localhost/x', { method: 'POST', body: { token: 'zz-wrong' } }))).status).toBe(404)
    expect((await cancelPOST(req('http://localhost/x', { method: 'POST', body: { token: row.token } }))).status).toBe(200)
    expect((await prisma.restockSignup.findUniqueOrThrow({ where: { id: row.id } })).cancelledAt).not.toBeNull()
    await prisma.productVariant.update({ where: { id: p.variants[0].id }, data: { inventory: 5 } })
    await runRestockAlerts()
    expect(sentTo(e)).toHaveLength(0)
    await prisma.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } })
  })

  it('the email is RUO-safe: no maker names, no dosing, has the RUO footer', () => {
    const o = T.restockAlert({ productName: 'P', sizeName: '5 mg', productUrl: 'https://x.invalid/p', cancelUrl: 'https://x.invalid/c' })
    const all = `${o.subject}\n${o.html}\n${o.text}`
    expect(all).not.toMatch(/\b(Lance|IPS|AgeR?E?code|Lingke|Chromate)\b/i)
    expect(all).not.toMatch(/\b(dos(e|ing|age)|inject|subcutaneous)\b/i)
    expect(o.html).toContain('Research Use Only')
    expect(o.html).toContain('https://x.invalid/c')
  })
})
