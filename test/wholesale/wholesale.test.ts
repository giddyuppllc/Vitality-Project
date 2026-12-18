import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { POST as inquire } from '@/app/api/wholesale/inquire/route'
import { POST as placeOrder } from '@/app/api/wholesale/orders/route'
import { PATCH as adminPatch } from '@/app/api/admin/wholesale/[id]/route'
import { PUT as settingsPut } from '@/app/api/admin/wholesale/settings/route'
import { POST as markPaid } from '@/app/api/admin/orders/[id]/mark-paid/route'
import { PATCH as orderPatch } from '@/app/api/admin/orders/[id]/route'
import WholesalePortalPage from '@/app/(store)/wholesale/portal/page'
import WholesalePage from '@/app/(store)/wholesale/page'
import { getWholesaleAccess, getWholesaleCatalogue, WHOLESALE_MIN_SETTING } from '@/lib/wholesale'
import { expireUnpaidZelleOrders } from '@/lib/zelle-expiry'
import { fakeEmail, makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const mockedSend = vi.mocked(sendEmail)

// A distinctive wholesale price so a leak is easy to spot in rendered output.
const WS_PRICE = 777_123 // $7,771.23
const WS_PRICE_TEXT = '7,771.23'

function inquiryBody(email: string, over: Record<string, unknown> = {}) {
  return {
    businessName: 'ZZ Research Labs',
    contactName: 'ZZ Contact',
    email,
    phone: '555-010-0000',
    website: 'https://zz.example.invalid',
    businessType: 'Research laboratory',
    shippingState: 'FL',
    expectedVolume: '$10,000 – $25,000 / month',
    message: 'zz test inquiry',
    ...over,
  }
}

async function makeAccount(status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED', linkUser = true) {
  const user = await makeUser({ tag: `ws-${status.toLowerCase()}` })
  const account = await prisma.wholesaleAccount.create({
    data: {
      email: user.email,
      userId: linkUser ? user.id : null,
      businessName: `ZZ Biz ${uniq()}`,
      contactName: 'ZZ Buyer',
      phone: '555-010-0001',
      status,
    },
  })
  return { user, account }
}

/** A sized product with wholesale prices on two sizes, one size not offered wholesale. */
async function makeCatalogue() {
  const product = await prisma.product.create({
    data: { name: `ZZ-TEST Peptide ${uniq()}`, slug: `zz-ws-${uniq()}`, description: 'x', price: 5000, status: 'ACTIVE' },
  })
  const v10 = await prisma.productVariant.create({ data: { productId: product.id, name: '10mg', price: 5000 } })
  const v20 = await prisma.productVariant.create({ data: { productId: product.id, name: '20mg', price: 9000 } })
  const vNone = await prisma.productVariant.create({ data: { productId: product.id, name: '50mg', price: 15000 } })
  await prisma.productEconomics.create({
    data: { productId: product.id, variantKey: v10.id, variantId: v10.id, wholesalePrice: 2500, supplierCost: 1111, marketMedian: 4444 },
  })
  await prisma.productEconomics.create({
    data: { productId: product.id, variantKey: v20.id, variantId: v20.id, wholesalePrice: WS_PRICE, supplierCost: 2222 },
  })
  await prisma.productEconomics.create({
    data: { productId: product.id, variantKey: vNone.id, variantId: vNone.id, wholesalePrice: null, supplierCost: 3333 },
  })
  const draft = await prisma.product.create({
    data: { name: `ZZ-TEST Draft ${uniq()}`, slug: `zz-ws-d-${uniq()}`, description: 'x', price: 5000, status: 'DRAFT' },
  })
  await prisma.productEconomics.create({ data: { productId: draft.id, variantKey: '', wholesalePrice: 1000 } })
  return { product, v10, v20, vNone, draft }
}

const address = { name: 'ZZ Receiving', line1: '1 Test Way', city: 'Tampa', state: 'FL', zip: '33601' }

function orderReq(body: Record<string, unknown>) {
  return req('http://localhost/api/wholesale/orders', { method: 'POST', body })
}

/** Text + props of a server component's element tree (client components are not invoked). */
function dump(node: unknown): string {
  const seen = new WeakSet<object>()
  const walk = (v: unknown, key = ''): string => {
    if (v == null || typeof v === 'boolean' || typeof v === 'function' || typeof v === 'symbol') return ''
    if (typeof v !== 'object') return `${key ? `"${key}":` : ''}${String(v)} `
    if (seen.has(v)) return ''
    seen.add(v)
    if (Array.isArray(v)) return v.map((x) => walk(x)).join('')
    const el = v as { $$typeof?: unknown; props?: Record<string, unknown> }
    if (el.$$typeof) return walk(el.props ?? {})
    return Object.entries(v as Record<string, unknown>)
      .map(([k, x]) => walk(x, k))
      .join('')
  }
  return walk(node)
}

describe('wholesale', () => {
  let admin: { id: string; email: string }
  let cat: Awaited<ReturnType<typeof makeCatalogue>>
  beforeAll(async () => {
    admin = await makeUser({ tag: 'ws-admin', role: 'ADMIN' })
    cat = await makeCatalogue()
    await prisma.siteSetting.deleteMany({ where: { key: WHOLESALE_MIN_SETTING } })
  })
  beforeEach(() => {
    mockedSend.mockClear()
    setSession(null)
  })
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

  // ─── Inquiry ────────────────────────────────────────────────────────────
  describe('inquiry', () => {
    it('creates a PENDING account and notifies the admin', async () => {
      process.env.ADMIN_EMAIL = 'zz-admin@example.invalid'
      const email = fakeEmail('ws-inq')
      const res = await inquire(req('http://localhost/api/wholesale/inquire', { body: inquiryBody(email.toUpperCase()) }))
      expect(res.status).toBe(200)
      const acct = await prisma.wholesaleAccount.findUniqueOrThrow({ where: { email } })
      expect(acct.status).toBe('PENDING')
      expect(acct.businessType).toBe('Research laboratory')
      await vi.waitFor(() =>
        expect(mockedSend).toHaveBeenCalledWith(expect.objectContaining({ to: 'zz-admin@example.invalid', subject: expect.stringContaining('[Wholesale] New inquiry') })),
      )
    })

    it('refreshes a PENDING one and re-opens a REJECTED one', async () => {
      const email = fakeEmail('ws-inq2')
      await inquire(req('http://localhost/x', { body: inquiryBody(email) }))
      await inquire(req('http://localhost/x', { body: inquiryBody(email, { businessName: 'ZZ Renamed' }) }))
      expect((await prisma.wholesaleAccount.findUniqueOrThrow({ where: { email } })).businessName).toBe('ZZ Renamed')
      await prisma.wholesaleAccount.update({ where: { email }, data: { status: 'REJECTED', adminNotes: 'keep me' } })
      await inquire(req('http://localhost/x', { body: inquiryBody(email, { message: 'updated' }) }))
      const a = await prisma.wholesaleAccount.findUniqueOrThrow({ where: { email } })
      expect(a.status).toBe('PENDING')
      expect(a.message).toBe('updated')
      expect(a.adminNotes).toBe('keep me')
    })

    it('never overwrites an APPROVED or SUSPENDED account, and answers the same', async () => {
      const fresh = await (await inquire(req('http://localhost/x', { body: inquiryBody(fakeEmail('ws-inq3')) }))).json()
      for (const status of ['APPROVED', 'SUSPENDED'] as const) {
        const { account } = await makeAccount(status)
        mockedSend.mockClear()
        const res = await inquire(req('http://localhost/x', { body: inquiryBody(account.email, { businessName: 'ZZ Hijack' }) }))
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual(fresh)
        const after = await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })
        expect(after.status).toBe(status)
        expect(after.businessName).toBe(account.businessName)
        expect(mockedSend).not.toHaveBeenCalled()
      }
    })

    it('rejects bad input with a readable 400', async () => {
      const res = await inquire(req('http://localhost/x', { body: inquiryBody('not-an-email') }))
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/email/i)
      const res2 = await inquire(req('http://localhost/x', { body: inquiryBody(fakeEmail('ws-bad'), { expectedVolume: 'lots' }) }))
      expect(res2.status).toBe(400)
    })

    it('is rate-limited per IP', async () => {
      const headers = { 'x-forwarded-for': '10.250.250.250' }
      const statuses: number[] = []
      for (let i = 0; i < 6; i++) {
        statuses.push((await inquire(req('http://localhost/x', { body: inquiryBody(fakeEmail('ws-rl')), headers }))).status)
      }
      expect(statuses.slice(0, 5).every((s) => s === 200)).toBe(true)
      expect(statuses[5]).toBe(429)
    })
  })

  // ─── Admin review ───────────────────────────────────────────────────────
  describe('admin review', () => {
    const act = (id: string, body: Record<string, unknown>) =>
      adminPatch(req('http://localhost/x', { method: 'PATCH', body }), params({ id }))

    it('is admin-only', async () => {
      const { account } = await makeAccount('PENDING', false)
      setSession({ id: account.id, email: account.email })
      expect((await act(account.id, { action: 'approve' })).status).toBe(401)
      setSession(null)
      expect((await act(account.id, { action: 'approve' })).status).toBe(401)
    })

    it('approving links an existing login with a password — no set-password token', async () => {
      asAdmin()
      const user = await makeUser({ tag: 'ws-existing' })
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: 'zz-hash' } })
      const account = await prisma.wholesaleAccount.create({
        data: { email: user.email, businessName: 'ZZ Existing', contactName: 'ZZ', status: 'PENDING' },
      })
      const res = await act(account.id, { action: 'approve' })
      expect(res.status).toBe(200)
      const after = await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })
      expect(after.status).toBe('APPROVED')
      expect(after.userId).toBe(user.id)
      expect(after.reviewedById).toBe(admin.id)
      expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).resetToken).toBeNull()
      const mail = mockedSend.mock.calls.find((c) => c[0].to === user.email)?.[0]
      expect(mail?.subject).toMatch(/approved/i)
      expect(mail?.html).not.toContain('/auth/reset-password/')
      expect(await prisma.auditLog.count({ where: { action: 'wholesale.approve', entityId: account.id, userId: admin.id } })).toBe(1)
    })

    it('approving with no login creates one (no password) and emails a set-password link', async () => {
      asAdmin()
      const email = fakeEmail('ws-new')
      const account = await prisma.wholesaleAccount.create({
        data: { email, businessName: 'ZZ New', contactName: 'ZZ New Contact', status: 'PENDING' },
      })
      expect((await act(account.id, { action: 'approve' })).status).toBe(200)
      const user = await prisma.user.findUniqueOrThrow({ where: { email } })
      expect(user.passwordHash).toBeNull()
      expect(user.role).toBe('CUSTOMER')
      expect(user.resetToken).toBeTruthy()
      expect(user.resetTokenExpiry!.getTime()).toBeGreaterThan(Date.now() + 6 * 86400e3)
      expect((await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })).userId).toBe(user.id)
      const mail = mockedSend.mock.calls.find((c) => c[0].to === email)?.[0]
      expect(mail?.html).toContain(`/auth/reset-password/${user.resetToken}`)
    })

    it('enforces the status machine and audits reject / suspend / reinstate / notes', async () => {
      asAdmin()
      const { account } = await makeAccount('PENDING')
      expect((await act(account.id, { action: 'suspend' })).status).toBe(409)
      expect((await act(account.id, { action: 'reinstate' })).status).toBe(409)
      expect((await act(account.id, { action: 'reject' })).status).toBe(200)
      expect((await act(account.id, { action: 'reject' })).status).toBe(409)
      expect((await act(account.id, { action: 'approve' })).status).toBe(200)
      expect((await act(account.id, { action: 'suspend' })).status).toBe(200)
      expect((await act(account.id, { action: 'reinstate' })).status).toBe(200)
      expect((await act(account.id, { adminNotes: 'zz called them' })).status).toBe(200)
      const after = await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })
      expect(after.status).toBe('APPROVED')
      expect(after.adminNotes).toBe('zz called them')
      const actions = (await prisma.auditLog.findMany({ where: { entityId: account.id }, select: { action: true } })).map((a) => a.action)
      expect(actions).toEqual(
        expect.arrayContaining(['wholesale.reject', 'wholesale.approve', 'wholesale.suspend', 'wholesale.reinstate', 'wholesale.notes']),
      )
    })

    it('the minimum setting is admin-only, validated and audited', async () => {
      setSession(null)
      expect((await settingsPut(req('http://localhost/x', { method: 'PUT', body: { minOrderCents: 100 } }))).status).toBe(401)
      asAdmin()
      expect((await settingsPut(req('http://localhost/x', { method: 'PUT', body: { minOrderCents: -5 } }))).status).toBe(400)
      expect((await settingsPut(req('http://localhost/x', { method: 'PUT', body: { minOrderCents: 600_000 } }))).status).toBe(200)
      expect((await prisma.siteSetting.findUniqueOrThrow({ where: { key: WHOLESALE_MIN_SETTING } })).value).toBe('600000')
      expect(await prisma.auditLog.count({ where: { action: 'wholesale.settings', userId: admin.id } })).toBeGreaterThan(0)
      await prisma.siteSetting.delete({ where: { key: WHOLESALE_MIN_SETTING } })
    })
  })

  // ─── Portal access ─────────────────────────────────────────────────────
  describe('portal access', () => {
    it('only an APPROVED account linked to this login is approved', async () => {
      expect((await getWholesaleAccess(null)).kind).toBe('anonymous')
      const nobody = await makeUser({ tag: 'ws-nobody' })
      expect((await getWholesaleAccess(nobody)).kind).toBe('none')
      for (const status of ['PENDING', 'REJECTED', 'SUSPENDED'] as const) {
        const { user } = await makeAccount(status)
        const a = await getWholesaleAccess(user)
        expect(a.kind === 'account' && a.status === status && !a.approved).toBe(true)
      }
      const { user } = await makeAccount('APPROVED')
      const ok = await getWholesaleAccess(user)
      expect(ok.kind === 'account' && ok.approved).toBe(true)
      // Approved by email, but not linked to this login: status only.
      const unlinked = await makeAccount('APPROVED', false)
      const u = await getWholesaleAccess(unlinked.user)
      expect(u.kind === 'account' && !u.approved).toBe(true)
    })

    it('the portal sends wholesale prices to approved accounts only', async () => {
      const approved = await makeAccount('APPROVED')
      setSession(approved.user)
      const ok = dump(await WholesalePortalPage())
      expect(ok).toContain(String(WS_PRICE))

      const viewers: Array<{ id: string; email: string } | null> = [null, (await makeUser({ tag: 'ws-anon2' }))]
      for (const status of ['PENDING', 'REJECTED', 'SUSPENDED'] as const) viewers.push((await makeAccount(status)).user)
      viewers.push((await makeAccount('APPROVED', false)).user)
      for (const v of viewers) {
        setSession(v)
        const html = dump(await WholesalePortalPage()) + dump(await WholesalePage())
        expect(html).not.toContain(String(WS_PRICE))
        expect(html).not.toContain(WS_PRICE_TEXT)
      }
    })

    it('the catalogue carries only ACTIVE sizes with a wholesale price — never cost or market numbers', async () => {
      const lines = (await getWholesaleCatalogue()).filter((l) => l.productId === cat.product.id || l.productId === cat.draft.id)
      expect(lines.map((l) => l.size).sort()).toEqual(['10mg', '20mg'])
      const json = JSON.stringify(lines)
      for (const leaked of ['supplierCost', 'marketMedian', '1111', '2222', '4444']) expect(json).not.toContain(leaked)
    })
  })

  // ─── Ordering ──────────────────────────────────────────────────────────
  describe('ordering', () => {
    const bigOrder = (over: Record<string, unknown> = {}) => ({
      items: [{ productId: cat.product.id, variantId: cat.v20.id, quantity: 1, price: 1, unitPrice: 1, total: 1 }],
      paymentMethod: 'zelle',
      shippingAddress: address,
      notes: 'PO 123',
      subtotal: 1,
      total: 1,
      ...over,
    })

    it('anonymous → 401; pending / rejected / suspended / unlinked → 403, nothing created', async () => {
      setSession(null)
      expect((await placeOrder(orderReq(bigOrder()))).status).toBe(401)
      const users = [await makeUser({ tag: 'ws-none' })]
      for (const status of ['PENDING', 'REJECTED', 'SUSPENDED'] as const) users.push((await makeAccount(status)).user)
      users.push((await makeAccount('APPROVED', false)).user)
      for (const u of users) {
        setSession(u)
        expect((await placeOrder(orderReq(bigOrder()))).status).toBe(403)
        expect(await prisma.order.count({ where: { userId: u.id } })).toBe(0)
      }
    })

    it('prices every line on the server, ignoring client prices', async () => {
      const { user } = await makeAccount('APPROVED')
      setSession(user)
      const res = await placeOrder(
        orderReq(
          bigOrder({
            items: [
              { productId: cat.product.id, variantId: cat.v20.id, quantity: 1, price: 1 },
              { productId: cat.product.id, variantId: cat.v10.id, quantity: 2, price: 1 },
              { productId: cat.product.id, variantId: cat.v10.id, quantity: 1, price: 1 },
            ],
          }),
        ),
      )
      expect(res.status).toBe(200)
      const body = await res.json()
      const order = await prisma.order.findUniqueOrThrow({ where: { id: body.orderId }, include: { items: true, shippingAddress: true } })
      expect(order.subtotal).toBe(WS_PRICE + 3 * 2500)
      expect(order.total).toBe(order.subtotal)
      expect(order.items.find((i) => i.variantId === cat.v20.id)?.price).toBe(WS_PRICE)
      const ten = order.items.find((i) => i.variantId === cat.v10.id)
      expect(ten?.price).toBe(2500)
      expect(ten?.quantity).toBe(3) // duplicate lines merged
      expect(order).toMatchObject({
        salesChannel: 'WHOLESALE',
        paymentMethod: 'zelle',
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        shipping: 0,
        tax: 0,
        discount: 0,
        storeCreditUsed: 0,
        loyaltyPointsUsed: 0,
        affiliateId: null,
      })
      expect(order.notes).toContain('Shipping and any tax are added to your invoice')
      expect(order.notes).toContain('PO 123')
      expect(order.shippingAddress?.city).toBe('Tampa')
    })

    it('refuses an order below the minimum (default $5,000, then the admin setting)', async () => {
      const { user } = await makeAccount('APPROVED')
      setSession(user)
      const small = bigOrder({ items: [{ productId: cat.product.id, variantId: cat.v10.id, quantity: 199 }] }) // $4,975
      const res = await placeOrder(orderReq(small))
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/5,000/)
      await prisma.siteSetting.create({ data: { key: WHOLESALE_MIN_SETTING, value: '100000' } })
      try {
        expect((await placeOrder(orderReq(small))).status).toBe(200)
      } finally {
        await prisma.siteSetting.delete({ where: { key: WHOLESALE_MIN_SETTING } })
      }
    })

    it('refuses sizes not offered wholesale, inactive products, foreign or missing sizes', async () => {
      const { user } = await makeAccount('APPROVED')
      setSession(user)
      const other = await prisma.product.create({
        data: { name: `ZZ-TEST other ${uniq()}`, slug: `zz-ws-o-${uniq()}`, description: 'x', price: 100, status: 'ACTIVE' },
      })
      const foreign = await prisma.productVariant.create({ data: { productId: other.id, name: 'x', price: 100 } })
      const bad = [
        { productId: cat.product.id, variantId: cat.vNone.id, quantity: 1000 },
        { productId: cat.draft.id, quantity: 1000 },
        { productId: cat.product.id, variantId: foreign.id, quantity: 1000 },
        { productId: cat.product.id, quantity: 1000 },
        { productId: 'zz-missing', quantity: 1000 },
      ]
      for (const line of bad) {
        const res = await placeOrder(orderReq(bigOrder({ items: [{ productId: cat.product.id, variantId: cat.v20.id, quantity: 1 }, line] })))
        expect(res.status).toBe(400)
      }
      expect(await prisma.order.count({ where: { userId: user.id } })).toBe(0)
    })

    it('a member buying wholesale gets no member discount, freebies, peptide credits or store credit', async () => {
      const { user } = await makeAccount('APPROVED')
      const m = await prisma.membership.create({
        data: { userId: user.id, tier: 'PREMIUM', status: 'ACTIVE', freePeptideCreditsThisPeriod: 3 },
      })
      await prisma.storeCredit.create({ data: { userId: user.id, balance: 50_000 } })
      setSession(user)
      const res = await placeOrder(orderReq(bigOrder({ paymentMethod: 'paylink' })))
      expect(res.status).toBe(200)
      const order = await prisma.order.findUniqueOrThrow({ where: { id: (await res.json()).orderId }, include: { items: true } })
      expect(order.items).toHaveLength(1)
      expect(order.discount).toBe(0)
      expect(order.storeCreditUsed).toBe(0)
      expect(order.total).toBe(WS_PRICE)
      expect(order.paymentMethod).toBe('paylink')
      expect((await prisma.membership.findUniqueOrThrow({ where: { id: m.id } })).freePeptidesUsedThisPeriod).toBe(0)
      expect((await prisma.storeCredit.findUniqueOrThrow({ where: { userId: user.id } })).balance).toBe(50_000)
    })

    it('emails the buyer and the admin; a pay-link order says so prominently', async () => {
      process.env.ADMIN_EMAIL = 'zz-admin@example.invalid'
      const { user, account } = await makeAccount('APPROVED')
      setSession(user)
      const res = await placeOrder(orderReq(bigOrder({ paymentMethod: 'paylink' })))
      const { orderNumber } = await res.json()
      await vi.waitFor(() => expect(mockedSend.mock.calls.length).toBeGreaterThanOrEqual(2))
      const toAdmin = mockedSend.mock.calls.find((c) => c[0].to === 'zz-admin@example.invalid')![0]
      expect(toAdmin.subject).toContain('SEND PAY LINK')
      expect(toAdmin.subject).toContain(orderNumber)
      expect(toAdmin.html).toContain('Action needed — send a pay link')
      expect(toAdmin.html).toContain(user.email)
      expect(toAdmin.html).toContain(account.phone!)
      const toBuyer = mockedSend.mock.calls.find((c) => c[0].to === user.email)![0]
      expect(toBuyer.subject).toMatch(/pay link/i)
      expect(toBuyer.html).not.toMatch(/dos(e|ing)/i)
    })

    it('a Zelle order shows the Zelle details to the buyer', async () => {
      await prisma.siteSetting.upsert({ where: { key: 'zellePhone' }, update: { value: '555-000-1234' }, create: { key: 'zellePhone', value: '555-000-1234' } })
      try {
        const { user } = await makeAccount('APPROVED')
        setSession(user)
        const res = await placeOrder(orderReq(bigOrder()))
        const body = await res.json()
        expect(body.zelle.primary).toBe('555-000-1234')
        await vi.waitFor(() => expect(mockedSend.mock.calls.some((c) => c[0].to === user.email)).toBe(true))
        const toBuyer = mockedSend.mock.calls.find((c) => c[0].to === user.email)![0]
        expect(toBuyer.html).toContain('555-000-1234')
        expect(toBuyer.html).toContain(`#${body.orderNumber}`)
      } finally {
        await prisma.siteSetting.delete({ where: { key: 'zellePhone' } })
      }
    })
  })

  // ─── Paid paths ────────────────────────────────────────────────────────
  describe('paid paths', () => {
    async function wholesaleOrderWithAffiliate(channel: 'WHOLESALE' | 'DIRECT', paymentMethod = 'paylink') {
      const { user } = await makeAccount('APPROVED')
      const affUser = await makeUser({ tag: 'ws-aff' })
      const aff = await prisma.affiliate.create({ data: { userId: affUser.id, code: `ZZWS${uniq().toUpperCase()}`, status: 'ACTIVE' } })
      const p = await prisma.product.create({
        data: { name: `ZZ-TEST paid ${uniq()}`, slug: `zz-ws-p-${uniq()}`, description: 'x', price: 1000, status: 'ACTIVE', inventory: 100 },
      })
      const order = await prisma.order.create({
        data: {
          orderNumber: `ZZ-WS-${uniq()}`,
          userId: user.id,
          email: user.email,
          subtotal: 600_000,
          total: 600_000,
          paymentMethod,
          salesChannel: channel,
          affiliateId: aff.id,
          items: { create: [{ productId: p.id, name: 'x', price: 600_000, quantity: 1, total: 600_000 }] },
        },
      })
      return { user, aff, order, p }
    }

    it('mark-paid releases a WHOLESALE order with no loyalty points or affiliate commission', async () => {
      asAdmin()
      const { user, aff, order, p } = await wholesaleOrderWithAffiliate('WHOLESALE')
      const res = await markPaid(req('http://localhost/x', { method: 'POST' }), params({ id: order.id }))
      expect(res.status).toBe(200)
      const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } })
      expect(after.paymentStatus).toBe('PAID')
      expect(after.status).toBe('PROCESSING')
      expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).inventory).toBe(99) // fulfilment pipeline ran
      expect(await prisma.loyaltyTransaction.count({ where: { orderId: order.id } })).toBe(0)
      expect(await prisma.loyaltyAccount.findUnique({ where: { userId: user.id } })).toBeNull()
      expect(await prisma.affiliateCommission.count({ where: { orderId: order.id } })).toBe(0)
      expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: aff.id } })).totalEarned).toBe(0)
      const confirm = mockedSend.mock.calls.find((c) => c[0].to === user.email)?.[0]
      expect(confirm?.subject).toMatch(/wholesale order/i)
      expect(confirm?.html).not.toMatch(/Zelle payment of/)
    })

    it('the order PATCH paid path applies the same guard', async () => {
      asAdmin()
      const { user, aff, order } = await wholesaleOrderWithAffiliate('WHOLESALE', 'zelle')
      const res = await orderPatch(req('http://localhost/x', { method: 'PATCH', body: { paymentStatus: 'PAID' } }), params({ id: order.id }))
      expect(res.status).toBe(200)
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus).toBe('PAID')
      expect(await prisma.loyaltyTransaction.count({ where: { orderId: order.id } })).toBe(0)
      expect(await prisma.loyaltyAccount.findUnique({ where: { userId: user.id } })).toBeNull()
      expect(await prisma.affiliateCommission.count({ where: { affiliateId: aff.id } })).toBe(0)
    })

    it('control: the same DIRECT order does earn points and commission', async () => {
      asAdmin()
      const { order, aff } = await wholesaleOrderWithAffiliate('DIRECT', 'zelle')
      expect((await markPaid(req('http://localhost/x', { method: 'POST' }), params({ id: order.id }))).status).toBe(200)
      expect(await prisma.loyaltyTransaction.count({ where: { orderId: order.id } })).toBe(1)
      expect(await prisma.affiliateCommission.count({ where: { affiliateId: aff.id } })).toBe(1)
    })

    it('unpaid-Zelle expiry treats wholesale Zelle orders like any Zelle order and leaves pay-link orders alone', async () => {
      const old = new Date(Date.now() - 30 * 86400e3)
      const { order: zelle } = await wholesaleOrderWithAffiliate('WHOLESALE', 'zelle')
      const { order: direct } = await wholesaleOrderWithAffiliate('DIRECT', 'zelle')
      const { order: paylink } = await wholesaleOrderWithAffiliate('WHOLESALE', 'paylink')
      await prisma.order.updateMany({ where: { id: { in: [zelle.id, direct.id, paylink.id] } }, data: { createdAt: old } })
      // Own the precondition: another file sets this shared setting to 0 (never expire).
      await prisma.siteSetting.deleteMany({ where: { key: 'zelle.unpaidExpiryDays' } })
      await expireUnpaidZelleOrders()
      const status = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status
      expect(await status(zelle.id)).toBe('CANCELLED')
      expect(await status(direct.id)).toBe('CANCELLED')
      expect(await status(paylink.id)).toBe('PENDING')
    })
  })
})
