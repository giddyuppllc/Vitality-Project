import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { parseCsv } from '@/lib/csv'
import { GET as newsletterGET } from '@/app/api/admin/newsletter/route'
import { PATCH as newsletterPATCH } from '@/app/api/admin/newsletter/[id]/route'
import { GET as cartsGET } from '@/app/api/admin/abandoned-carts/route'
import { GET as chatsGET } from '@/app/api/admin/chats/route'
import { GET as chatGET } from '@/app/api/admin/chats/[id]/route'
import { GET as interestGET } from '@/app/api/admin/shipping/interest/route'
import { GET as clicksGET } from '@/app/api/admin/affiliates/clicks/route'
import { GET as segmentCustomersGET } from '@/app/api/admin/segments/[id]/customers/route'
import { GET as rfmGET } from '@/app/api/admin/insights/rfm/route'
import { listAbandonedCarts, parseCartLines } from '@/lib/admin/abandoned-carts'
import { landingPathOf, recordClickAndRedirect } from '@/lib/affiliate-tracking'
import { logChatMessage, openChatSession } from '@/lib/chat-log'
import { fakeEmail, makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const H = 60 * 60 * 1000
let orderSeq = 0
const orderNo = () => `ZZV-${uniq()}-${++orderSeq}`

describe('admin visibility pages (Part A)', () => {
  let admin: { id: string; email: string }
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
  beforeAll(async () => {
    admin = await makeUser({ tag: 'vis-admin', role: 'ADMIN' })
  })

  describe('newsletter', () => {
    it('lists, filters by status, searches, exports CSV and unsubscribes with an audit row', async () => {
      asAdmin()
      const tag = uniq()
      const confirmed = await prisma.newsletterSubscriber.create({ data: { email: `zz-nl-${tag}-a@example.invalid`, confirmed: true, source: 'footer' } })
      await prisma.newsletterSubscriber.create({ data: { email: `zz-nl-${tag}-b@example.invalid`, confirmed: false } })
      await prisma.newsletterSubscriber.create({ data: { email: `zz-nl-${tag}-c@example.invalid`, confirmed: true, unsubscribed: true } })

      const all = await (await newsletterGET(req(`http://localhost/api/admin/newsletter?q=${tag}`))).json()
      expect(all.matching).toBe(3)
      expect(all.counts.total).toBeGreaterThanOrEqual(3)

      const pending = await (await newsletterGET(req(`http://localhost/api/admin/newsletter?q=${tag}&status=pending`))).json()
      expect(pending.rows.map((r: { email: string }) => r.email)).toEqual([`zz-nl-${tag}-b@example.invalid`])

      const csvRes = await newsletterGET(req(`http://localhost/api/admin/newsletter?q=${tag}&format=csv`))
      expect(csvRes.headers.get('content-type')).toContain('text/csv')
      const rows = parseCsv(await csvRes.text())
      expect(rows).toHaveLength(3)
      expect(Object.keys(rows[0])).toEqual(['email', 'name', 'status', 'source', 'tags', 'subscribed_at'])
      expect(rows.map((r) => r.status).sort()).toEqual(['confirmed', 'pending', 'unsubscribed'])

      const off = await newsletterPATCH(req('http://localhost/x', { method: 'PATCH', body: { subscribed: false } }), params({ id: confirmed.id }))
      expect(off.status).toBe(200)
      expect((await off.json()).status).toBe('unsubscribed')
      const on = await newsletterPATCH(req('http://localhost/x', { method: 'PATCH', body: { subscribed: true } }), params({ id: confirmed.id }))
      expect((await on.json()).status).toBe('confirmed')

      const audits = await prisma.auditLog.findMany({ where: { entityId: confirmed.id }, orderBy: { createdAt: 'asc' } })
      expect(audits.map((a) => a.action)).toEqual(['newsletter.unsubscribe', 'newsletter.resubscribe'])
      expect(audits[0].userId).toBe(admin.id)
    })

    it('resubscribing a pending address does not mark it confirmed', async () => {
      asAdmin()
      const s = await prisma.newsletterSubscriber.create({ data: { email: fakeEmail('nl-pend'), confirmed: false, unsubscribed: true } })
      const res = await newsletterPATCH(req('http://localhost/x', { method: 'PATCH', body: { subscribed: true } }), params({ id: s.id }))
      expect((await res.json()).status).toBe('pending')
    })

    it('rejects a bad body and an unknown id', async () => {
      asAdmin()
      expect((await newsletterPATCH(req('http://localhost/x', { method: 'PATCH', body: { subscribed: 'yes' } }), params({ id: 'x' }))).status).toBe(400)
      expect((await newsletterPATCH(req('http://localhost/x', { method: 'PATCH', body: { subscribed: false } }), params({ id: 'zz-missing' }))).status).toBe(404)
    })
  })

  describe('abandoned carts', () => {
    it('keeps the latest snapshot per shopper and classes converted / abandoned / recovered', async () => {
      asAdmin()
      const now = Date.now()
      const cart = (name: string, qty = 1) => JSON.stringify([{ productId: 'p1', variantId: null, name, quantity: qty }])

      // 1) abandoned, reminder sent, then recovered 2 days later
      const u1 = await makeUser({ tag: 'ac-rec' })
      await prisma.cartAbandonment.create({ data: { userId: u1.id, email: u1.email, cartJson: cart('Old'), subtotal: 1000, createdAt: new Date(now - 5 * 24 * H) } })
      const s1 = await prisma.cartAbandonment.create({ data: { userId: u1.id, email: u1.email, cartJson: cart('BPC', 2), subtotal: 9000, createdAt: new Date(now - 4 * 24 * H) } })
      await prisma.outboundMessage.create({ data: { userId: u1.id, toEmail: u1.email, channel: 'EMAIL', subject: '[abandoned-cart] You left 1 item', body: 'x', createdAt: new Date(now - 3 * 24 * H) } })
      const o1 = await prisma.order.create({ data: { orderNumber: orderNo(), userId: u1.id, email: u1.email, subtotal: 9000, total: 9500, createdAt: new Date(now - 2 * 24 * H) } })

      // 2) normal checkout within the hour — not abandoned
      const u2 = await makeUser({ tag: 'ac-conv' })
      await prisma.cartAbandonment.create({ data: { userId: u2.id, email: u2.email, cartJson: cart('X'), subtotal: 500, createdAt: new Date(now - 3 * H) } })
      await prisma.order.create({ data: { orderNumber: orderNo(), userId: u2.id, email: u2.email, subtotal: 500, total: 500, createdAt: new Date(now - 3 * H + 10 * 60 * 1000) } })

      // 3) guest email cart, never ordered
      const guest = fakeEmail('ac-guest')
      await prisma.cartAbandonment.create({ data: { email: guest, cartJson: cart('TB'), subtotal: 4000, createdAt: new Date(now - 6 * H) } })

      // 4) still shopping (20 min old) — excluded
      const u4 = await makeUser({ tag: 'ac-active' })
      await prisma.cartAbandonment.create({ data: { userId: u4.id, email: u4.email, cartJson: cart('Y'), subtotal: 700, createdAt: new Date(now - 20 * 60 * 1000) } })

      const { carts } = await listAbandonedCarts({ days: 30 })
      const by = (id: string) => carts.find((c) => c.id === id)
      const r1 = by(s1.id)!
      expect(r1).toBeTruthy()
      expect(r1.recovered).toBe(true)
      expect(r1.recoveredOrder?.id).toBe(o1.id)
      expect(r1.reminderSent).toBe(true)
      expect(r1.itemCount).toBe(2)
      expect(carts.filter((c) => c.userId === u1.id)).toHaveLength(1) // older snapshot collapsed
      expect(carts.some((c) => c.userId === u2.id)).toBe(false)
      expect(carts.some((c) => c.userId === u4.id)).toBe(false)
      const g = carts.find((c) => c.email === guest)!
      expect(g.recovered).toBe(false)
      expect(g.reminderSent).toBe(false)

      const res = await cartsGET(req('http://localhost/api/admin/abandoned-carts?days=30'))
      const body = await res.json()
      expect(body.stats.recovered).toBeGreaterThanOrEqual(1)
      expect(body.stats.recoveryRate).toBeGreaterThan(0)
      expect(body.stats.recoveredValue).toBeGreaterThanOrEqual(9500)

      const csv = parseCsv(await (await cartsGET(req('http://localhost/api/admin/abandoned-carts?days=30&format=csv'))).text())
      const line = csv.find((r) => r.email === u1.email)!
      expect(line).toMatchObject({ items: '2 x BPC', cart_value_usd: '90.00', reminder_sent: 'yes', recovered: 'yes', recovered_total_usd: '95.00' })
    })

    it('survives a malformed cart snapshot', () => {
      expect(parseCartLines('not json')).toEqual([])
      expect(parseCartLines('[{"name":"=cmd","quantity":"abc"}]')).toEqual([{ name: '=cmd', quantity: 1, productId: null, variantId: null }])
    })
  })

  describe('AI chat transcripts', () => {
    it('lists sessions with search + date filter, links the user, and shows a transcript in order', async () => {
      asAdmin()
      const word = `zzword${uniq()}`
      const u = await makeUser({ tag: 'chat-user' })
      // Same path as /api/ai/chat: the widget token opens the session, messages hang off its row id.
      const token = `chat-zz-${uniq()}`
      const anonId = await openChatSession(token, null)
      expect(anonId).toBeTruthy()
      await logChatMessage(anonId, 'user', `Do you ship ${word}?`)
      // Signing in mid-conversation links it; a second account can't take it over.
      expect(await openChatSession(token, u.id)).toBe(anonId)
      const other = await makeUser({ tag: 'chat-other' })
      await openChatSession(token, other.id)
      await logChatMessage(anonId, 'assistant', 'We ship within the US.')
      const s = await prisma.chatSession.findUniqueOrThrow({ where: { id: anonId! } })
      expect(s.userId).toBe(u.id)
      expect(await openChatSession('x'.repeat(500), null)).toBeNull()

      const found = await (await chatsGET(req(`http://localhost/api/admin/chats?q=${word}`))).json()
      expect(found.matching).toBe(1)
      expect(found.sessions[0]).toMatchObject({ id: s.id, messageCount: 2, user: { id: u.id } })
      expect(found.sessions[0].firstQuestion).toContain(word)

      const past = await (await chatsGET(req(`http://localhost/api/admin/chats?q=${word}&to=2000-01-01`))).json()
      expect(past.matching).toBe(0)

      const t = await (await chatGET(req('http://localhost/x'), params({ id: s.id }))).json()
      expect(t.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant'])
      expect(t.user.email).toBe(u.email)
      expect((await chatGET(req('http://localhost/x'), params({ id: 'zz-missing' }))).status).toBe(404)
    })
  })

  describe('shipping-region interest', () => {
    it('counts by region and exports CSV', async () => {
      asAdmin()
      const country = `Z${uniq().slice(0, 6).toUpperCase()}`
      await prisma.shippingRegionInterest.createMany({
        data: [
          { email: fakeEmail('ri'), country, state: 'North' },
          { email: fakeEmail('ri'), country, state: 'North' },
          { email: fakeEmail('ri'), country },
        ],
      })
      const body = await (await interestGET(req(`http://localhost/api/admin/shipping/interest?country=${country}`))).json()
      const mine = body.regions.filter((r: { country: string }) => r.country === country)
      expect(mine.find((r: { state: string | null }) => r.state === 'North').count).toBe(2)
      expect(mine.find((r: { state: string | null }) => r.state === null).count).toBe(1)
      expect(body.rows).toHaveLength(3)

      const csv = parseCsv(await (await interestGET(req(`http://localhost/api/admin/shipping/interest?country=${country}&format=csv`))).text())
      expect(csv).toHaveLength(3)
      expect(Object.keys(csv[0])).toEqual(['email', 'country', 'state', 'source', 'signed_up_at'])
    })
  })

  describe('affiliate click log', () => {
    it('records the landing page and reports clicks / conversions per affiliate', async () => {
      asAdmin()
      const owner = await makeUser({ tag: 'aff-owner' })
      const code = `ZZ${uniq().toUpperCase()}`
      const aff = await prisma.affiliate.create({ data: { userId: owner.id, code, status: 'ACTIVE' } })

      const r = await recordClickAndRedirect(req(`http://localhost/r/${code}`), code, '/products/zz-thing?utm=x')
      expect(r.status).toBeGreaterThanOrEqual(300)
      const click = await prisma.affiliateClick.findFirstOrThrow({ where: { affiliateId: aff.id } })
      expect(click.landingPath).toBe('/products/zz-thing?utm=x')
      await prisma.affiliateClick.create({ data: { affiliateId: aff.id, ip: 'x', sessionId: 'zz-s2', converted: true, landingPath: '/' } })

      const body = await (await clicksGET(req(`http://localhost/api/admin/affiliates/clicks?affiliateId=${aff.id}`))).json()
      expect(body.stats).toMatchObject({ total: 2, converted: 1, conversionRate: 0.5 })
      expect(body.matching).toBe(2)

      const overall = await (await clicksGET(req('http://localhost/api/admin/affiliates/clicks'))).json()
      expect(overall.byAffiliate.find((a: { code: string }) => a.code === code)).toMatchObject({ clicks: 2, converted: 1 })

      const csv = parseCsv(await (await clicksGET(req(`http://localhost/api/admin/affiliates/clicks?affiliateId=${aff.id}&format=csv`))).text())
      expect(csv).toHaveLength(2)
      expect(Object.keys(csv[0])).toEqual(['clicked_at', 'affiliate_code', 'landing_page', 'referrer', 'converted'])
      expect(Object.keys(csv[0])).not.toContain('ip')
    })

    it('landingPathOf keeps path + query only', () => {
      expect(landingPathOf('https://evil.example/x?y=1')).toBe('/x?y=1')
      expect(landingPathOf('/')).toBe('/')
    })
  })

  describe('segment + RFM exports', () => {
    it('exports every customer in a saved segment with paid totals, and audits it', async () => {
      asAdmin()
      const u = await makeUser({ tag: `seg-${uniq()}` })
      await prisma.order.create({ data: { orderNumber: orderNo(), userId: u.id, email: u.email, subtotal: 12345, total: 12345, paymentStatus: 'PAID' } })
      const tag = await prisma.tag.create({ data: { name: `zz-seg-${uniq()}` } })
      await prisma.userTag.create({ data: { userId: u.id, tagId: tag.id } })
      const seg = await prisma.savedSegment.create({
        data: { name: 'ZZ Segment Export', filters: JSON.stringify({ tagIds: [tag.id] }), createdBy: admin.id },
      })
      const res = await segmentCustomersGET(req(`http://localhost/x?format=csv`), params({ id: seg.id }))
      expect(res.headers.get('content-disposition')).toContain('segment-zz-segment-export')
      const rows = parseCsv(await res.text())
      expect(rows).toHaveLength(1)
      const me = rows.find((r) => r.email === u.email)
      expect(me).toMatchObject({ paid_orders: '1', lifetime_value_usd: '123.45' })
      expect(await prisma.auditLog.count({ where: { action: 'segment.export', entityId: seg.id } })).toBe(1)
    })

    it('exports RFM scores, optionally one segment', async () => {
      asAdmin()
      const all = parseCsv(await (await rfmGET(req('http://localhost/api/admin/insights/rfm?format=csv'))).text())
      expect(all.length).toBeGreaterThan(0)
      expect(Object.keys(all[0])).toContain('segment')
      const one = parseCsv(await (await rfmGET(req('http://localhost/api/admin/insights/rfm?format=csv&segment=NEW'))).text())
      expect(one.every((r) => r.segment === 'NEW')).toBe(true)
      const json = await (await rfmGET(req('http://localhost/api/admin/insights/rfm'))).json()
      expect(json.distribution).toBeTruthy()
    })
  })
})
