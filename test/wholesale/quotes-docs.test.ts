import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { POST as placeOrder } from '@/app/api/wholesale/orders/route'
import { PATCH as adminPatch } from '@/app/api/admin/wholesale/[id]/route'
import { PUT as pricingPut } from '@/app/api/admin/wholesale/[id]/pricing/route'
import { POST as infoRequestPost } from '@/app/api/admin/wholesale/[id]/info-request/route'
import { POST as docsPost } from '@/app/api/wholesale/documents/[token]/route'
import { GET as docGet } from '@/app/api/admin/wholesale/documents/[docId]/route'
import { POST as inquire } from '@/app/api/wholesale/inquire/route'
import WholesalePortalPage from '@/app/(store)/wholesale/portal/page'
import WholesaleDocumentsPage from '@/app/(store)/wholesale/documents/[token]/page'
import { getWholesaleCatalogue, priceWholesaleLines } from '@/lib/wholesale'
import { wholesaleDocsDir } from '@/lib/wholesale-docs'
import { fakeEmail, makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const mockedSend = vi.mocked(sendEmail)

// Distinctive figures, so any leak is easy to spot in rendered output.
const STD_10 = 2_500
const STD_20 = 3_100
const QUOTE_10 = 1_987
const QUOTE_50 = 4_321
const COSTS = [91_357, 92_468, 93_579]
const SUPPLIER_REF = 'ZZ-SECRET-SUPPLIER-REF'
const MARKET = 97_531

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

/** Text + props of a server component's element tree (client components are not invoked). */
function dump(node: unknown): string {
  const seen = new WeakSet<object>()
  const walk = (v: unknown, key = ''): string => {
    if (v == null || typeof v === 'boolean' || typeof v === 'function' || typeof v === 'symbol') return ''
    if (typeof v !== 'object') return `${key ? `"${key}":` : ''}${String(v)} `
    if (seen.has(v)) return ''
    seen.add(v)
    if (Array.isArray(v)) return v.map((x) => walk(x)).join('')
    if (v instanceof Date) return `${v.toISOString()} `
    const el = v as { $$typeof?: unknown; props?: Record<string, unknown> }
    if (el.$$typeof) return walk(el.props ?? {})
    return Object.entries(v as Record<string, unknown>)
      .map(([k, x]) => walk(x, k))
      .join('')
  }
  return walk(node)
}

function expectNoCost(text: string) {
  for (const leaked of ['supplierCost', 'supplierRef', 'marketMedian', SUPPLIER_REF, String(MARKET), ...COSTS.map(String)]) {
    expect(text).not.toContain(leaked)
  }
  for (const c of COSTS) expect(text).not.toContain((c / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }))
}

async function makeAccount(status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'INFO_REQUESTED') {
  const user = await makeUser({ tag: `wsq-${status.toLowerCase()}` })
  const account = await prisma.wholesaleAccount.create({
    data: { email: user.email, userId: user.id, businessName: `ZZ Quote ${uniq()}`, contactName: 'ZZ Buyer', phone: '555-010-0002', status },
  })
  return { user, account }
}

async function makeCatalogue() {
  const product = await prisma.product.create({
    data: { name: `ZZ-TEST Quote Peptide ${uniq()}`, slug: `zz-wsq-${uniq()}`, description: 'x', price: 5000, status: 'ACTIVE' },
  })
  const v10 = await prisma.productVariant.create({ data: { productId: product.id, name: '10mg', price: 5000 } })
  const v20 = await prisma.productVariant.create({ data: { productId: product.id, name: '20mg', price: 9000 } })
  const v50 = await prisma.productVariant.create({ data: { productId: product.id, name: '50mg', price: 15000 } })
  await prisma.productEconomics.create({
    data: { productId: product.id, variantKey: v10.id, variantId: v10.id, wholesalePrice: STD_10, supplierCost: COSTS[0], supplierRef: SUPPLIER_REF, marketMedian: MARKET },
  })
  await prisma.productEconomics.create({
    data: { productId: product.id, variantKey: v20.id, variantId: v20.id, wholesalePrice: STD_20, supplierCost: COSTS[1], supplierRef: SUPPLIER_REF },
  })
  // 50mg: not offered at the standard level.
  await prisma.productEconomics.create({
    data: { productId: product.id, variantKey: v50.id, variantId: v50.id, wholesalePrice: null, supplierCost: COSTS[2], supplierRef: SUPPLIER_REF },
  })
  return { product, v10, v20, v50 }
}

const address = { name: 'ZZ Receiving', line1: '2 Test Way', city: 'Tampa', state: 'FL', zip: '33601' }
const order = (items: Array<Record<string, unknown>>) =>
  req('http://localhost/api/wholesale/orders', { method: 'POST', body: { items, paymentMethod: 'zelle', shippingAddress: address } })

let ipSeq = 0
function docsReq(token: string, files: Array<{ name: string; type: string; buf: Buffer }>, reply = '') {
  const form = new FormData()
  for (const f of files) form.append('files', new File([new Uint8Array(f.buf)], f.name, { type: f.type }))
  if (reply) form.append('reply', reply)
  ipSeq += 1
  return new NextRequest(`http://localhost/api/wholesale/documents/${token}`, {
    method: 'POST',
    body: form,
    headers: { 'x-forwarded-for': `10.77.${Math.floor(ipSeq / 250)}.${ipSeq % 250}` },
  })
}

describe('wholesale quotes + information requests', () => {
  let admin: { id: string; email: string }
  let cat: Awaited<ReturnType<typeof makeCatalogue>>
  beforeAll(async () => {
    admin = await makeUser({ tag: 'wsq-admin', role: 'ADMIN' })
    cat = await makeCatalogue()
    await prisma.siteSetting.deleteMany({ where: { key: 'wholesale.minOrderCents' } })
    process.env.ADMIN_EMAIL = 'zz-admin@example.invalid'
  })
  beforeEach(() => {
    mockedSend.mockClear()
    setSession(null)
  })
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
  const putPricing = (id: string, body: Record<string, unknown>) =>
    pricingPut(req('http://localhost/x', { method: 'PUT', body }), params({ id }))
  const quoteBody = (version: string | null = null) => ({
    version,
    note: 'ZZ net-30 after the first order',
    lines: [
      { productId: cat.product.id, variantKey: cat.v10.id, mode: 'custom', price: QUOTE_10 },
      { productId: cat.product.id, variantKey: cat.v20.id, mode: 'off' },
      { productId: cat.product.id, variantKey: cat.v50.id, mode: 'custom', price: QUOTE_50 },
    ],
  })

  // ─── Quoted pricing ─────────────────────────────────────────────────────
  describe('quoted pricing', () => {
    it('is admin-only and validated', async () => {
      const { user, account } = await makeAccount('APPROVED')
      setSession(user)
      expect((await putPricing(account.id, quoteBody())).status).toBe(401)
      asAdmin()
      const bad = { version: null, lines: [{ productId: cat.product.id, variantKey: cat.v10.id, mode: 'custom', price: 0 }] }
      expect((await putPricing(account.id, bad)).status).toBe(400)
      const foreign = { version: null, lines: [{ productId: cat.product.id, variantKey: 'zz-not-a-size', mode: 'off' }] }
      expect((await putPricing(account.id, foreign)).status).toBe(400)
      const noSize = { version: null, lines: [{ productId: cat.product.id, variantKey: '', mode: 'off' }] }
      expect((await putPricing(account.id, noSize)).status).toBe(400)
      expect(await prisma.wholesaleQuotePrice.count({ where: { accountId: account.id } })).toBe(0)
    })

    it('the portal and the orders API charge the account its quoted prices, server-side', async () => {
      const { user, account } = await makeAccount('APPROVED')
      asAdmin()
      const res = await putPricing(account.id, quoteBody())
      expect(res.status).toBe(200)

      // Catalogue: 10mg at the quote, 20mg not offered, 50mg offered only to them.
      const mine = (await getWholesaleCatalogue(account.id)).filter((l) => l.productId === cat.product.id)
      expect(mine.map((l) => [l.size, l.unitPrice])).toEqual([['10mg', QUOTE_10], ['50mg', QUOTE_50]])
      const standard = (await getWholesaleCatalogue()).filter((l) => l.productId === cat.product.id)
      expect(standard.map((l) => [l.size, l.unitPrice])).toEqual([['10mg', STD_10], ['20mg', STD_20]])

      setSession(user)
      const portal = dump(await WholesalePortalPage())
      expect(portal).toContain(String(QUOTE_10))
      expect(portal).toContain(String(QUOTE_50))
      expect(portal).not.toContain(String(STD_20))
      expect(portal).toContain('ZZ net-30 after the first order')

      // Client prices are ignored; the quote is what is charged.
      const ok = await placeOrder(order([
        { productId: cat.product.id, variantId: cat.v10.id, quantity: 300, price: 1 },
        { productId: cat.product.id, variantId: cat.v50.id, quantity: 10, price: 1 },
      ]))
      expect(ok.status).toBe(200)
      const placed = await prisma.order.findUniqueOrThrow({ where: { id: (await ok.json()).orderId }, include: { items: true } })
      expect(placed.items.find((i) => i.variantId === cat.v10.id)?.price).toBe(QUOTE_10)
      expect(placed.items.find((i) => i.variantId === cat.v50.id)?.price).toBe(QUOTE_50)
      expect(placed.subtotal).toBe(300 * QUOTE_10 + 10 * QUOTE_50)

      // A size quoted "not offered" is refused even though it has a standard price.
      const off = await placeOrder(order([{ productId: cat.product.id, variantId: cat.v20.id, quantity: 500 }]))
      expect(off.status).toBe(400)
      expect((await off.json()).error).toMatch(/not available wholesale/)

      // Another approved account still pays standard and can't buy the 50mg.
      const other = await makeAccount('APPROVED')
      const std = await priceWholesaleLines([{ productId: cat.product.id, variantId: cat.v10.id, quantity: 1 }], other.account.id)
      expect(std.lines[0].price).toBe(STD_10)
      setSession(other.user)
      expect((await placeOrder(order([{ productId: cat.product.id, variantId: cat.v50.id, quantity: 500 }]))).status).toBe(400)
    })

    it('emails an approved account once per save (deduped), never a pending one, and audits', async () => {
      const { account } = await makeAccount('APPROVED')
      asAdmin()
      const res = await putPricing(account.id, quoteBody())
      const body = await res.json()
      expect(body.emailSent).toBe(true)
      const mails = mockedSend.mock.calls.filter((c) => c[0].to === account.email)
      expect(mails).toHaveLength(1)
      expect(mails[0][0].subject).toMatch(/pricing is ready/i)
      expect(mails[0][0].html).toContain('/wholesale/portal')
      expect(mails[0][0].html).toContain('ZZ net-30')
      // The email carries no prices at all.
      expect(mails[0][0].html).not.toContain((QUOTE_10 / 100).toFixed(2))
      expectNoCost(mails[0][0].html + (mails[0][0].text ?? ''))
      expect(await prisma.notificationLog.count({ where: { key: 'wholesale.pricing_ready', dedupeKey: { startsWith: `${account.id}:pricing:` } } })).toBe(1)

      // Notify off → no email.
      mockedSend.mockClear()
      expect((await putPricing(account.id, { ...quoteBody(body.pricingUpdatedAt), notify: false })).status).toBe(200)
      expect(mockedSend.mock.calls.filter((c) => c[0].to === account.email)).toHaveLength(0)

      const pending = await makeAccount('PENDING')
      mockedSend.mockClear()
      const p = await putPricing(pending.account.id, quoteBody())
      expect((await p.json()).emailSent).toBeNull()
      expect(mockedSend.mock.calls.filter((c) => c[0].to === pending.account.email)).toHaveLength(0)

      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'wholesale.pricing', entityId: account.id, userId: admin.id } })
      expect(audit.metadata).toContain('custom')
      expectNoCost(audit.metadata ?? '')
    })

    it('a save based on a stale version is refused (409) and changes nothing', async () => {
      const { account } = await makeAccount('APPROVED')
      asAdmin()
      const first = await (await putPricing(account.id, { ...quoteBody(), notify: false })).json()
      // Someone loaded the page before that save → still holds version null.
      const stale = await putPricing(account.id, { version: null, lines: [], notify: false })
      expect(stale.status).toBe(409)
      expect(await prisma.wholesaleQuotePrice.count({ where: { accountId: account.id } })).toBe(3)
      // With the right version, clearing everything back to standard works.
      expect((await putPricing(account.id, { version: first.pricingUpdatedAt, lines: [], note: null, notify: false })).status).toBe(200)
      expect(await prisma.wholesaleQuotePrice.count({ where: { accountId: account.id } })).toBe(0)
      expect((await getWholesaleCatalogue(account.id)).filter((l) => l.productId === cat.product.id).map((l) => l.unitPrice)).toEqual([STD_10, STD_20])
    })
  })

  // ─── No cost leak ───────────────────────────────────────────────────────
  describe('supplier cost never reaches a wholesale surface', () => {
    it('portal, catalogue, orders API response and the buyer email carry no cost fields', async () => {
      const { user, account } = await makeAccount('APPROVED')
      asAdmin()
      await putPricing(account.id, { ...quoteBody(), notify: false })
      setSession(user)
      expectNoCost(dump(await WholesalePortalPage()))
      expectNoCost(JSON.stringify(await getWholesaleCatalogue(account.id)))
      expectNoCost(JSON.stringify(await getWholesaleCatalogue()))
      mockedSend.mockClear()
      const res = await placeOrder(order([{ productId: cat.product.id, variantId: cat.v10.id, quantity: 300 }]))
      expect(res.status).toBe(200)
      const json = await res.json()
      expectNoCost(JSON.stringify(json))
      for (const k of Object.keys(json)) expect(k).not.toMatch(/cost|supplier|market|margin/i)
      await vi.waitFor(() => expect(mockedSend.mock.calls.some((c) => c[0].to === user.email)).toBe(true))
      for (const c of mockedSend.mock.calls) expectNoCost(`${c[0].subject}${c[0].html}${c[0].text ?? ''}`)
    })
  })

  // ─── Request more information ───────────────────────────────────────────
  describe('request more information', () => {
    const ask = (id: string, body: Record<string, unknown>) =>
      infoRequestPost(req('http://localhost/x', { method: 'POST', body }), params({ id }))

    async function requestFor(account: { id: string; email: string }) {
      asAdmin()
      mockedSend.mockClear()
      const res = await ask(account.id, { items: ['business_license', 'tax_id'], message: 'ZZ please include your EIN letter' })
      expect(res.status).toBe(200)
      const mail = mockedSend.mock.calls.find((c) => c[0].to === account.email)![0]
      const token = /\/wholesale\/documents\/([A-Za-z0-9_-]+)/.exec(mail.html)![1]
      setSession(null)
      return { token, mail, body: await res.json() }
    }

    it('is admin-only, validated, and only from PENDING / INFO_REQUESTED', async () => {
      const { user, account } = await makeAccount('PENDING')
      setSession(user)
      expect((await ask(account.id, { items: ['tax_id'] })).status).toBe(401)
      asAdmin()
      expect((await ask(account.id, { items: [], message: '' })).status).toBe(400)
      expect((await ask(account.id, { items: ['other'] })).status).toBe(400)
      expect((await ask(account.id, { items: ['not-a-thing'] })).status).toBe(400)
      for (const status of ['APPROVED', 'REJECTED', 'SUSPENDED'] as const) {
        const a = await makeAccount(status)
        expect((await ask(a.account.id, { items: ['tax_id'] })).status).toBe(409)
      }
      expect((await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })).status).toBe('PENDING')
    })

    it('full flow: request → email link → upload + reply → back to PENDING, admin alerted, audited, admin-only download', async () => {
      const { account } = await makeAccount('PENDING')
      const { token, mail, body } = await requestFor(account)
      expect(body.status).toBe('INFO_REQUESTED')
      expect(body.uploadUrl).toBeNull() // only returned when the email failed
      expect(mail.subject).toMatch(/more information/i)
      expect(mail.html).toContain('Business license or resale certificate')
      expect(mail.html).toContain('ZZ please include your EIN letter')
      const reqRow = await prisma.wholesaleInfoRequest.findFirstOrThrow({ where: { accountId: account.id } })
      expect(reqRow.tokenHash).not.toBe(token) // only the hash is stored
      expect(reqRow.expiresAt.getTime()).toBeGreaterThan(Date.now() + 13 * 86400e3)
      expect((await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })).status).toBe('INFO_REQUESTED')

      const page = dump(await WholesaleDocumentsPage({ params: Promise.resolve({ token }) }))
      expect(page).toContain(account.businessName)
      expect(page).toContain('Tax ID / EIN')

      mockedSend.mockClear()
      const res = await docsPost(
        docsReq(token, [
          { name: 'license.pdf', type: 'application/pdf', buf: PDF },
          { name: 'ein letter.png', type: 'image/png', buf: PNG },
        ], 'ZZ here you go'),
        params({ token }),
      )
      expect(res.status).toBe(200)
      expect((await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })).status).toBe('PENDING')
      const answered = await prisma.wholesaleInfoRequest.findUniqueOrThrow({ where: { id: reqRow.id }, include: { documents: true } })
      expect(answered.status).toBe('RESPONDED')
      expect(answered.reply).toBe('ZZ here you go')
      expect(answered.documents.map((d) => d.mimeType).sort()).toEqual(['application/pdf', 'image/png'])

      // Stored privately: in the private docs dir, nowhere under public/.
      const dir = wholesaleDocsDir()
      for (const d of answered.documents) {
        expect(existsSync(path.join(dir, d.storageKey))).toBe(true)
        expect(path.join(dir, d.storageKey)).not.toContain(`${path.sep}public${path.sep}`)
      }
      expect(readdirSync(path.join(process.cwd(), 'public')).some((f) => answered.documents.some((d) => f === d.storageKey))).toBe(false)

      await vi.waitFor(() => expect(mockedSend.mock.calls.some((c) => c[0].to === 'zz-admin@example.invalid')).toBe(true))
      const alert = mockedSend.mock.calls.find((c) => c[0].to === 'zz-admin@example.invalid')![0]
      expect(alert.subject).toContain('Documents received')
      expect(await prisma.adminNotification.count({ where: { entityId: account.id, title: { contains: 'documents received' , mode: 'insensitive' } } })).toBe(1)
      const actions = (await prisma.auditLog.findMany({ where: { entityId: account.id }, select: { action: true } })).map((a) => a.action)
      expect(actions).toEqual(expect.arrayContaining(['wholesale.info_request', 'wholesale.info_received']))

      // The link works once.
      const again = await docsPost(docsReq(token, [{ name: 'x.pdf', type: 'application/pdf', buf: PDF }]), params({ token }))
      expect(again.status).toBe(410)
      expect(dump(await WholesaleDocumentsPage({ params: Promise.resolve({ token }) }))).toContain('already have your answer')

      // Downloads: admin only, always as an attachment.
      const doc = answered.documents.find((d) => d.mimeType === 'application/pdf')!
      setSession(null)
      expect((await docGet(req('http://localhost/x'), params({ docId: doc.id }))).status).toBe(401)
      setSession({ id: account.userId!, email: account.email })
      expect((await docGet(req('http://localhost/x'), params({ docId: doc.id }))).status).toBe(401)
      asAdmin()
      const dl = await docGet(req('http://localhost/x'), params({ docId: doc.id }))
      expect(dl.status).toBe(200)
      expect(dl.headers.get('content-disposition')).toMatch(/^attachment;/)
      expect(dl.headers.get('x-content-type-options')).toBe('nosniff')
      expect(Buffer.from(await dl.arrayBuffer()).equals(PDF)).toBe(true)
    })

    it('a wrong token is refused (404) and the page says the link is not valid', async () => {
      const { account } = await makeAccount('PENDING')
      const { token } = await requestFor(account)
      const wrong = token.slice(0, -4) + (token.endsWith('AAAA') ? 'BBBB' : 'AAAA')
      expect((await docsPost(docsReq(wrong, [{ name: 'a.pdf', type: 'application/pdf', buf: PDF }]), params({ token: wrong }))).status).toBe(404)
      expect((await docsPost(docsReq('short', [{ name: 'a.pdf', type: 'application/pdf', buf: PDF }]), params({ token: 'short' }))).status).toBe(404)
      expect(dump(await WholesaleDocumentsPage({ params: Promise.resolve({ token: wrong }) }))).toContain("isn't valid")
      expect((await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })).status).toBe('INFO_REQUESTED')
      expect(await prisma.wholesaleDocument.count({ where: { accountId: account.id } })).toBe(0)
    })

    it('an expired link is refused (410) and nothing is stored', async () => {
      const { account } = await makeAccount('PENDING')
      const { token } = await requestFor(account)
      await prisma.wholesaleInfoRequest.updateMany({ where: { accountId: account.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
      const res = await docsPost(docsReq(token, [{ name: 'a.pdf', type: 'application/pdf', buf: PDF }]), params({ token }))
      expect(res.status).toBe(410)
      expect((await res.json()).error).toMatch(/expired/)
      expect(dump(await WholesaleDocumentsPage({ params: Promise.resolve({ token }) }))).toContain('expired')
      expect(await prisma.wholesaleDocument.count({ where: { accountId: account.id } })).toBe(0)
      expect((await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })).status).toBe('INFO_REQUESTED')
    })

    it('a newer request supersedes the old link', async () => {
      const { account } = await makeAccount('PENDING')
      const first = await requestFor(account)
      const second = await requestFor(account)
      expect((await docsPost(docsReq(first.token, [], 'zz old'), params({ token: first.token }))).status).toBe(410)
      expect((await docsPost(docsReq(second.token, [], 'zz new'), params({ token: second.token }))).status).toBe(200)
      expect((await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: account.id } })).status).toBe('PENDING')
    })

    it('refuses files that are not really PDF / JPG / PNG, and empty answers — without using up the link', async () => {
      const { account } = await makeAccount('PENDING')
      const { token } = await requestFor(account)
      const html = Buffer.from('<html><script>alert(1)</script></html>')
      expect((await docsPost(docsReq(token, [{ name: 'evil.pdf', type: 'application/pdf', buf: html }]), params({ token }))).status).toBe(415)
      expect((await docsPost(docsReq(token, []), params({ token }))).status).toBe(400)
      expect((await prisma.wholesaleInfoRequest.findFirstOrThrow({ where: { accountId: account.id } })).status).toBe('OPEN')
      expect((await docsPost(docsReq(token, [{ name: 'ok.pdf', type: 'application/pdf', buf: PDF }]), params({ token }))).status).toBe(200)
    })

    it('approve / reject work from INFO_REQUESTED; a re-sent inquiry keeps waiting on the documents', async () => {
      const a = await makeAccount('INFO_REQUESTED')
      asAdmin()
      expect((await adminPatch(req('http://localhost/x', { method: 'PATCH', body: { action: 'reject' } }), params({ id: a.account.id }))).status).toBe(200)
      const b = await makeAccount('INFO_REQUESTED')
      expect((await adminPatch(req('http://localhost/x', { method: 'PATCH', body: { action: 'approve' } }), params({ id: b.account.id }))).status).toBe(200)

      const email = fakeEmail('wsq-inq')
      const acct = await prisma.wholesaleAccount.create({ data: { email, businessName: 'ZZ Old', contactName: 'ZZ', status: 'INFO_REQUESTED' } })
      setSession(null)
      const res = await inquire(req('http://localhost/x', {
        body: {
          businessName: 'ZZ Renamed', contactName: 'ZZ Contact', email, phone: '555-010-0000', businessType: 'Research laboratory',
          shippingState: 'FL', expectedVolume: '$10,000 – $25,000 / month',
        },
      }))
      expect(res.status).toBe(200)
      const after = await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id: acct.id } })
      expect(after.businessName).toBe('ZZ Renamed')
      expect(after.status).toBe('INFO_REQUESTED')
    })

    it('the portal tells an INFO_REQUESTED applicant to check their email, with no prices', async () => {
      const { user } = await makeAccount('INFO_REQUESTED')
      setSession(user)
      const html = dump(await WholesalePortalPage())
      expect(html).toContain('We need a little more information')
      expect(html).not.toContain(String(STD_10))
    })
  })
})
