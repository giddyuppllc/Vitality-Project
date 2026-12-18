import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { MAX_ATTEMPTS, isNotificationEnabled, notifyAdmin, notifyEmail } from '@/lib/notify'
import { NOTIFICATIONS, getNotificationDef, toggleSettingKey } from '@/lib/notify/catalog'
import { notifyPendingPaylinks, notifyStuckOrders, runStockNotifications, sendReviewRequests } from '@/lib/notify/jobs'
import * as T from '@/lib/email-templates'
import { PATCH as orderPatch } from '@/app/api/admin/orders/[id]/route'
import { POST as markPaid } from '@/app/api/admin/orders/[id]/mark-paid/route'
import { POST as refund } from '@/app/api/admin/orders/[id]/refund/route'
import { PATCH as accountSettings } from '@/app/api/account/settings/route'
import { GET as prefsGet, PATCH as prefsPatch } from '@/app/api/account/notifications/route'
import { POST as reviewPost } from '@/app/api/reviews/route'
import { POST as payout } from '@/app/api/admin/affiliates/[id]/payout/route'
import { PATCH as wholesaleAct } from '@/app/api/admin/wholesale/[id]/route'
import { expireUnpaidZelleOrders } from '@/lib/zelle-expiry'
import { fakeEmail, makeUser, params, req, setSession } from '../helpers'

const mockedSend = vi.mocked(sendEmail)
const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const DAY = 86400e3

async function order(over: Record<string, unknown> = {}) {
  return prisma.order.create({
    data: { orderNumber: `ZZ-NT-${uniq()}`, email: fakeEmail('nt-order'), subtotal: 1000, total: 1000, ...over },
  })
}
const sentTo = (to: string) => mockedSend.mock.calls.filter((c) => c[0].to === to)
const logRows = (key: string, dedupeKey: string) => prisma.notificationLog.findMany({ where: { key, dedupeKey } })
const settle = () => new Promise((r) => setTimeout(r, 60))

const touchedSettings = new Set<string>()
async function setSwitch(key: string, channel: 'email' | 'inapp', on: boolean) {
  const k = toggleSettingKey(key, channel)
  touchedSettings.add(k)
  await prisma.siteSetting.upsert({ where: { key: k }, create: { key: k, value: on ? 'on' : 'off' }, update: { value: on ? 'on' : 'off' } })
}

describe('store notifications', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'nt-admin', role: 'ADMIN' })
  })
  beforeEach(() => {
    mockedSend.mockClear()
    process.env.ADMIN_EMAIL = 'zz-nt-owner@example.invalid'
  })
  afterEach(async () => {
    await prisma.siteSetting.deleteMany({ where: { key: { in: [...touchedSettings] } } })
    touchedSettings.clear()
    setSession(null)
  })
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

  // ─── catalog ──────────────────────────────────────────────────────────────
  describe('catalog', () => {
    it('keys are unique and every key the code sends is listed', () => {
      const keys = NOTIFICATIONS.map((n) => n.key)
      expect(new Set(keys).size).toBe(keys.length)
      const used = new Set<string>()
      const walk = (dir: string) => {
        for (const f of readdirSync(dir)) {
          const p = path.join(dir, f)
          if (statSync(p).isDirectory()) walk(p)
          else if (/\.tsx?$/.test(f)) {
            const src = readFileSync(p, 'utf8')
            if (!/notify(Email|Admin)\(/.test(src)) continue
            for (const m of src.matchAll(/key:\s*['"]([a-z_]+\.[a-z_.]+)['"]/g)) used.add(m[1])
            for (const m of src.matchAll(/key:\s*[^,\n]*\?\s*['"]([a-z_]+\.[a-z_]+)['"]\s*:\s*['"]([a-z_]+\.[a-z_]+)['"]/g)) {
              used.add(m[1])
              used.add(m[2])
            }
          }
        }
      }
      walk(path.resolve(__dirname, '../../src'))
      const unknown = [...used].filter((k) => !getNotificationDef(k) && !k.startsWith('notify.'))
      expect(unknown).toEqual([])
      expect(used.size).toBeGreaterThan(50)
    })

    it('every marketing notification has a customer opt-out category', () => {
      for (const n of NOTIFICATIONS) if (n.kind === 'marketing') expect((n as { prefCategory?: string }).prefCategory).toBeTruthy()
    })

    it('new customer emails never name the maker or labs, never give dosing, never show cost', () => {
      const outputs = [
        T.passwordChanged({ name: 'A', changedAt: new Date(), via: 'settings' }),
        T.emailChanged({ name: 'A', oldEmail: 'a@x.invalid', newEmail: 'b@x.invalid' }),
        T.orderExpired({ orderNumber: 'X1', customerName: 'A', days: 14, creditReturnedCents: 500 }),
        T.orderProcessing({ orderNumber: 'X1', customerName: 'A' }),
        T.orderCancelled({ orderNumber: 'X1', customerName: 'A', wasPaid: true, creditReturnedCents: 0 }),
        T.backInStock({ name: 'A', productName: 'P', productUrl: 'https://x.invalid/p' }),
        T.reviewRequest({ name: 'A', orderNumber: 'X1', products: [{ name: 'P', url: 'https://x.invalid/p' }] }),
        T.membershipTierChanged({ name: 'A', fromPlan: 'Club', toPlan: 'Plus', peptideCredits: 1 }),
        T.wholesaleInquiryReceived({ contactName: 'A', businessName: 'B' }),
        T.wholesaleDeclined({ contactName: 'A', businessName: 'B' }),
        T.wholesaleSuspended({ contactName: 'A', businessName: 'B' }),
        T.affiliateDeclined({ name: 'A' }),
        T.affiliatePayoutSent({ name: 'A', amountCents: 1000, method: 'paypal', commissions: 2 }),
      ]
      for (const o of outputs) {
        const all = `${o.subject}\n${o.html}\n${o.text}`
        expect(all).not.toMatch(/\b(Lance|IPS|Integrative Practice|AgeR?E?code|Lingke|Chromate)\b/i)
        expect(all).not.toMatch(/\b(dos(e|ing|age)|inject|subcutaneous|human use is)\b/i)
        expect(all).not.toMatch(/supplier|cost price/i)
        expect(o.html).toContain('Research Use Only')
      }
    })
  })

  // ─── engine ───────────────────────────────────────────────────────────────
  describe('engine', () => {
    it('sends once per event: a retry or a re-run is a duplicate', async () => {
      const to = fakeEmail('nt-once')
      const content = { subject: 'zz once', html: '<p>x</p>' }
      const id = uniq()
      expect((await notifyEmail({ key: 'order.shipped', dedupeKey: id, to, content })).outcome).toBe('sent')
      expect((await notifyEmail({ key: 'order.shipped', dedupeKey: id, to, content })).outcome).toBe('duplicate')
      await Promise.all([1, 2, 3].map(() => notifyEmail({ key: 'order.shipped', dedupeKey: id, to, content })))
      expect(sentTo(to)).toHaveLength(1)
      const rows = await logRows('order.shipped', id)
      expect(rows).toHaveLength(1)
      expect(rows[0].status).toBe('SENT')
    })

    it('concurrent first sends still produce exactly one email', async () => {
      const to = fakeEmail('nt-race')
      const id = uniq()
      const results = await Promise.all(
        Array.from({ length: 5 }, () => notifyEmail({ key: 'order.delivered', dedupeKey: id, to, content: { subject: 's', html: 'h' } })),
      )
      expect(results.filter((r) => r.outcome === 'sent')).toHaveLength(1)
      expect(sentTo(to)).toHaveLength(1)
    })

    it('a switched-off type is not sent, and sends again when switched back on', async () => {
      const to = fakeEmail('nt-off')
      const id = uniq()
      await setSwitch('order.delivered', 'email', false)
      expect(await isNotificationEnabled('order.delivered', 'email')).toBe(false)
      expect((await notifyEmail({ key: 'order.delivered', dedupeKey: id, to, content: { subject: 's', html: 'h' } })).outcome).toBe('disabled')
      expect(sentTo(to)).toHaveLength(0)
      await setSwitch('order.delivered', 'email', true)
      expect((await notifyEmail({ key: 'order.delivered', dedupeKey: id, to, content: { subject: 's', html: 'h' } })).outcome).toBe('sent')
    })

    it('default-off types stay off until the owner switches them on', async () => {
      expect(await isNotificationEnabled('order.processing', 'email')).toBe(false)
      expect(await isNotificationEnabled('order.shipped', 'email')).toBe(true)
    })

    it('unknown keys are refused', async () => {
      // @ts-expect-error — not a catalog key
      const r = await notifyEmail({ key: 'zz.not_real', dedupeKey: uniq(), to: 'zz@example.invalid', content: { subject: 's', html: 'h' } })
      expect(r.outcome).toBe('disabled')
    })

    it('a failed send is logged, alerts the bell, retries on the next trigger, and gives up after the limit', async () => {
      const to = fakeEmail('nt-fail')
      const id = uniq()
      const content = { subject: 'zz fail', html: 'h' }
      mockedSend.mockResolvedValueOnce({ success: false, error: 'zz provider down' })
      const r1 = await notifyEmail({ key: 'order.delivered', dedupeKey: id, to, content })
      expect(r1).toEqual({ outcome: 'failed', error: 'zz provider down' })
      const [row] = await logRows('order.delivered', id)
      expect(row.status).toBe('FAILED')
      expect(row.error).toBe('zz provider down')
      const alert = await prisma.adminNotification.findFirst({ where: { type: 'EMAIL_FAILED', entityId: row.id } })
      expect(alert?.title).toContain(to)

      expect((await notifyEmail({ key: 'order.delivered', dedupeKey: id, to, content })).outcome).toBe('sent')
      const [after] = await logRows('order.delivered', id)
      expect(after.status).toBe('SENT')
      expect(after.attempts).toBe(2)

      // Exhausted retries are not tried again.
      const id2 = uniq()
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        mockedSend.mockResolvedValueOnce({ success: false, error: 'zz down' })
        expect((await notifyEmail({ key: 'order.delivered', dedupeKey: id2, to, content })).outcome).toBe('failed')
      }
      expect((await notifyEmail({ key: 'order.delivered', dedupeKey: id2, to, content })).outcome).toBe('duplicate')
    })

    it('a thrown provider error never escapes', async () => {
      mockedSend.mockRejectedValueOnce(new Error('zz boom'))
      const r = await notifyEmail({ key: 'order.delivered', dedupeKey: uniq(), to: fakeEmail('nt-throw'), content: { subject: 's', html: 'h' } })
      expect(r.outcome).toBe('failed')
    })

    it('marketing respects the customer opt-outs; transactional ignores them', async () => {
      const u = await makeUser({ tag: 'nt-optout' })
      await prisma.communicationPreference.create({ data: { userId: u.id, marketingEmail: true, emailOptOuts: ['cart_reminders'] } })
      const c = { subject: 's', html: 'h' }
      expect((await notifyEmail({ key: 'cart.abandoned', dedupeKey: uniq(), to: u.email, content: c })).outcome).toBe('opted_out')
      expect((await notifyEmail({ key: 'review.request', dedupeKey: uniq(), to: u.email, content: c })).outcome).toBe('sent')
      await prisma.communicationPreference.update({ where: { userId: u.id }, data: { marketingEmail: false } })
      expect((await notifyEmail({ key: 'review.request', dedupeKey: uniq(), to: u.email, content: c })).outcome).toBe('opted_out')
      expect((await notifyEmail({ key: 'order.shipped', dedupeKey: uniq(), to: u.email, content: c })).outcome).toBe('sent')
    })

    it('admin alerts: one bell entry per event, each channel switchable', async () => {
      const id = uniq()
      const args = {
        key: 'admin.order_stuck' as const,
        dedupeKey: id,
        inapp: { type: 'ORDER_STUCK' as const, title: `zz stuck ${id}`, body: 'b', entityId: id },
        email: { subject: `zz stuck ${id}`, html: 'h' },
      }
      expect(await notifyAdmin(args)).toEqual({ inapp: 'sent', email: 'sent' })
      expect(await notifyAdmin(args)).toEqual({ inapp: 'duplicate', email: 'duplicate' })
      expect(await prisma.adminNotification.count({ where: { entityId: id } })).toBe(1)
      expect(sentTo('zz-nt-owner@example.invalid')).toHaveLength(1)

      const id2 = uniq()
      await setSwitch('admin.order_stuck', 'inapp', false)
      expect(await notifyAdmin({ ...args, dedupeKey: id2, inapp: { ...args.inapp, entityId: id2 } })).toEqual({ inapp: 'disabled', email: 'sent' })
      expect(await prisma.adminNotification.count({ where: { entityId: id2 } })).toBe(0)

      delete process.env.ADMIN_EMAIL
      expect((await notifyAdmin({ ...args, dedupeKey: uniq() })).email).toBe('no_recipient')
    })
  })

  // ─── triggers ─────────────────────────────────────────────────────────────
  describe('triggers', () => {
    it('cancelling an order emails the customer once and rings the bell', async () => {
      asAdmin()
      const o = await order()
      const patch = () => orderPatch(req(`http://localhost/x/${o.id}`, { method: 'PATCH', body: { status: 'CANCELLED' } }), params({ id: o.id }))
      expect((await patch()).status).toBe(200)
      await vi.waitFor(async () => expect(await logRows('order.cancelled', o.id)).toHaveLength(1))
      expect((await patch()).status).toBe(200)
      await settle()
      const mails = sentTo(o.email)
      expect(mails).toHaveLength(1)
      expect(mails[0][0].subject).toContain('cancelled')
      await vi.waitFor(async () =>
        expect(await prisma.adminNotification.count({ where: { type: 'ORDER_CANCELLED', entityId: o.id } })).toBe(1),
      )
    })

    it('shipped: the order screen and the fulfilment path share one email', async () => {
      asAdmin()
      const o = await order({ paymentStatus: 'PAID', status: 'PROCESSING' })
      await orderPatch(req(`http://localhost/x`, { method: 'PATCH', body: { status: 'SHIPPED', trackingNumber: 'ZZ1' } }), params({ id: o.id }))
      await orderPatch(req(`http://localhost/x`, { method: 'PATCH', body: { status: 'PROCESSING' } }), params({ id: o.id }))
      await orderPatch(req(`http://localhost/x`, { method: 'PATCH', body: { status: 'SHIPPED' } }), params({ id: o.id }))
      await vi.waitFor(async () => expect(await logRows('order.shipped', o.id)).toHaveLength(1))
      await settle()
      expect(sentTo(o.email).filter((c) => c[0].subject.startsWith('Shipped'))).toHaveLength(1)
    })

    it('mark-paid: payment email + owner bell exactly once, even when clicked twice', async () => {
      asAdmin()
      const o = await order({ paymentMethod: 'zelle' })
      const pay = () => markPaid(req(`http://localhost/x`, { method: 'POST' }), params({ id: o.id }))
      expect((await pay()).status).toBe(200)
      expect((await pay()).status).toBe(200)
      await vi.waitFor(async () => expect((await logRows('order.payment_received', o.id))[0]?.status).toBe('SENT'))
      await settle()
      expect(sentTo(o.email).filter((c) => c[0].subject.startsWith('Payment received'))).toHaveLength(1)
      expect(await prisma.adminNotification.count({ where: { type: 'PAYMENT_RECEIVED', entityId: o.id } })).toBe(0) // no address → no [ship] alert
    })

    it('a refund emails the customer per refund and records it for admins', async () => {
      asAdmin()
      const o = await order({ paymentStatus: 'PAID', status: 'DELIVERED', paymentId: 'zz' })
      const res = await refund(
        req('http://localhost/x', { method: 'POST', body: { amount: 400, reason: 'zz partial', refundMethod: 'original' } }),
        params({ id: o.id }),
      )
      expect(res.status).toBe(200)
      const r = await prisma.refund.findFirstOrThrow({ where: { orderId: o.id } })
      await vi.waitFor(async () => expect(await logRows('order.refunded', r.id)).toHaveLength(1))
      await vi.waitFor(async () =>
        expect(await prisma.adminNotification.count({ where: { type: 'ORDER_REFUND_REQUEST', entityId: o.id } })).toBe(1),
      )
    })

    it('unpaid Zelle expiry tells the customer and the bell', async () => {
      // Owns its precondition: another file may leave expiry switched off.
      await prisma.siteSetting.deleteMany({ where: { key: 'zelle.unpaidExpiryDays' } })
      const o = await order({ paymentMethod: 'zelle', createdAt: new Date(Date.now() - 400 * DAY) })
      await expireUnpaidZelleOrders()
      await vi.waitFor(async () => expect(await logRows('order.expired', o.id)).toHaveLength(1))
      expect(sentTo(o.email)[0][0].subject).toContain('cancelled')
      expect(await prisma.adminNotification.count({ where: { type: 'ORDER_CANCELLED', entityId: o.id } })).toBe(1)
      await expireUnpaidZelleOrders()
      expect(sentTo(o.email)).toHaveLength(1)
    })

    it('password and email changes send security notices — the email one to the OLD address', async () => {
      const bcrypt = (await import('bcryptjs')).default
      const u = await makeUser({ tag: 'nt-sec' })
      await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash('zz-old-pass-1', 4) } })
      setSession(u)
      const newEmail = fakeEmail('nt-sec-new')
      const res = await accountSettings(
        req('http://localhost/x', { method: 'PATCH', body: { email: newEmail, currentPassword: 'zz-old-pass-1', newPassword: 'zz-new-pass-2' } }),
      )
      expect(res.status).toBe(200)
      await vi.waitFor(() => expect(sentTo(u.email).map((c) => c[0].subject)).toContain('Your Vitality Project sign-in email was changed'))
      await vi.waitFor(() => expect(sentTo(newEmail).map((c) => c[0].subject)).toContain('Your Vitality Project password was changed'))
    })

    it('a new review rings the bell for moderation', async () => {
      const u = await makeUser({ tag: 'nt-review' })
      const product = await prisma.product.create({
        data: { name: `ZZ-NT Review ${uniq()}`, slug: `zz-nt-r-${uniq()}`, description: 'x', price: 1000, status: 'ACTIVE' },
      })
      await order({ userId: u.id, paymentStatus: 'PAID', items: { create: [{ productId: product.id, name: 'x', price: 1000, quantity: 1, total: 1000 }] } })
      setSession(u)
      const res = await reviewPost(req('http://localhost/x', { body: { productId: product.id, rating: 5, title: 'zz great' } }))
      expect(res.status).toBe(201)
      const review = await res.json()
      await vi.waitFor(async () =>
        expect((await prisma.adminNotification.findFirst({ where: { type: 'REVIEW_NEW', entityId: review.id } }))?.title).toContain('5★'),
      )
    })

    it('an affiliate payout emails the affiliate', async () => {
      asAdmin()
      const u = await makeUser({ tag: 'nt-aff' })
      const aff = await prisma.affiliate.create({ data: { userId: u.id, code: `ZZNT${uniq()}`.toUpperCase(), status: 'ACTIVE' } })
      await prisma.affiliateCommission.create({ data: { affiliateId: aff.id, orderId: 'zz-o', amount: 2500, status: 'APPROVED' } })
      const res = await payout(req('http://localhost/x', { method: 'POST', body: { method: 'paypal', reference: 'ZZREF' } }), params({ id: aff.id }))
      expect(res.status).toBe(200)
      await vi.waitFor(() => expect(sentTo(u.email)[0]?.[0].subject).toBe('Your affiliate payout of $25.00 is on its way'))
    })

    it('declining a wholesale inquiry tells the business', async () => {
      asAdmin()
      const account = await prisma.wholesaleAccount.create({
        data: { email: fakeEmail('nt-ws'), businessName: `ZZ NT ${uniq()}`, contactName: 'ZZ', status: 'PENDING' },
      })
      const res = await wholesaleAct(req('http://localhost/x', { method: 'PATCH', body: { action: 'reject' } }), params({ id: account.id }))
      expect(res.status).toBe(200)
      expect((await res.json()).emailSent).toBe(true)
      expect(sentTo(account.email)[0][0].subject).toBe('Your Vitality Project wholesale inquiry')
    })
  })

  // ─── scheduled jobs ───────────────────────────────────────────────────────
  describe('scheduled jobs', () => {
    it('paid-but-unshipped orders alert the owner once; invoices are ignored', async () => {
      const o = await order({ paymentStatus: 'PAID', status: 'PROCESSING', createdAt: new Date(Date.now() - 5 * DAY) })
      const inv = await order({ paymentStatus: 'PAID', status: 'PROCESSING', notes: 'MEMBERSHIP:zz:PLUS', createdAt: new Date(Date.now() - 5 * DAY) })
      await notifyStuckOrders()
      await notifyStuckOrders()
      expect(await prisma.adminNotification.count({ where: { type: 'ORDER_STUCK', entityId: o.id } })).toBe(1)
      expect(await prisma.adminNotification.count({ where: { type: 'ORDER_STUCK', entityId: inv.id } })).toBe(0)
      expect(sentTo('zz-nt-owner@example.invalid').filter((c) => c[0].subject.includes(o.orderNumber))).toHaveLength(1)
    })

    it('the stuck threshold is the owner setting', async () => {
      touchedSettings.add('notify.stuckOrderDays')
      await prisma.siteSetting.upsert({ where: { key: 'notify.stuckOrderDays' }, create: { key: 'notify.stuckOrderDays', value: '10' }, update: { value: '10' } })
      const o = await order({ paymentStatus: 'PAID', status: 'PROCESSING', createdAt: new Date(Date.now() - 5 * DAY) })
      const r = await notifyStuckOrders()
      expect(r.thresholdDays).toBe(10)
      expect(await prisma.adminNotification.count({ where: { type: 'ORDER_STUCK', entityId: o.id } })).toBe(0)
    })

    it('pay-link orders unpaid after a day nudge the owner once', async () => {
      const o = await order({ paymentMethod: 'paylink', createdAt: new Date(Date.now() - 2 * DAY) })
      await notifyPendingPaylinks()
      await notifyPendingPaylinks()
      expect(await prisma.adminNotification.count({ where: { type: 'PAYLINK_REQUESTED', entityId: o.id } })).toBe(1)
    })

    it('sold out → bell once; back in stock → each wishlister emailed once (opt-outs respected)', async () => {
      const p = await prisma.product.create({
        data: { name: `ZZ-NT Stock ${uniq()}`, slug: `zz-nt-s-${uniq()}`, description: 'x', price: 1000, status: 'ACTIVE', inventory: 0 },
      })
      const fan = await makeUser({ tag: 'nt-fan' })
      const quiet = await makeUser({ tag: 'nt-quiet' })
      await prisma.communicationPreference.create({ data: { userId: quiet.id, emailOptOuts: ['back_in_stock'] } })
      await prisma.wishlistItem.createMany({ data: [{ userId: fan.id, productId: p.id }, { userId: quiet.id, productId: p.id }] })

      await runStockNotifications()
      await runStockNotifications()
      expect(await prisma.adminNotification.count({ where: { type: 'OUT_OF_STOCK', entityId: p.id } })).toBe(1)
      expect(sentTo(fan.email)).toHaveLength(0)

      await prisma.product.update({ where: { id: p.id }, data: { inventory: 12 } })
      await runStockNotifications()
      await runStockNotifications()
      expect(sentTo(fan.email)).toHaveLength(1)
      expect(sentTo(fan.email)[0][0].subject).toBe(`${p.name} is back in stock`)
      expect(sentTo(quiet.email)).toHaveLength(0)

      // A second sell-out is a new event.
      await prisma.product.update({ where: { id: p.id }, data: { inventory: 0 } })
      await runStockNotifications()
      expect(await prisma.adminNotification.count({ where: { type: 'OUT_OF_STOCK', entityId: p.id } })).toBe(2)
      await prisma.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } })
    })

    it('low-stock digest goes out at most once a day', async () => {
      const p = await prisma.product.create({
        data: { name: `ZZ-NT Low ${uniq()}`, slug: `zz-nt-l-${uniq()}`, description: 'x', price: 1000, status: 'ACTIVE', inventory: 2 },
      })
      const now = new Date(Date.now() + 1000 * DAY) // a day no other test touches
      await runStockNotifications(now)
      await runStockNotifications(now)
      const digests = sentTo('zz-nt-owner@example.invalid').filter((c) => c[0].subject.startsWith('[Admin] Low stock'))
      expect(digests).toHaveLength(1)
      expect(digests[0][0].html).toContain(p.name)
      await prisma.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } })
    })

    it('review requests: once per delivered order, skipped when opted out or already reviewed', async () => {
      const product = await prisma.product.create({
        data: { name: `ZZ-NT Rev ${uniq()}`, slug: `zz-nt-rv-${uniq()}`, description: 'x', price: 1000, status: 'ACTIVE' },
      })
      const items = { create: [{ productId: product.id, name: 'x', price: 1000, quantity: 1, total: 1000 }] }
      const a = await makeUser({ tag: 'nt-rev-a' })
      const b = await makeUser({ tag: 'nt-rev-b' })
      const c = await makeUser({ tag: 'nt-rev-c' })
      await prisma.communicationPreference.create({ data: { userId: b.id, emailOptOuts: ['review_requests'] } })
      await prisma.review.create({ data: { userId: c.id, productId: product.id, rating: 4 } })
      const oa = await order({ userId: a.id, email: a.email, paymentStatus: 'PAID', status: 'DELIVERED', items })
      await order({ userId: b.id, email: b.email, paymentStatus: 'PAID', status: 'DELIVERED', items })
      await order({ userId: c.id, email: c.email, paymentStatus: 'PAID', status: 'DELIVERED', items })
      const later = new Date(Date.now() + 8 * DAY)
      await sendReviewRequests(later)
      await sendReviewRequests(later)
      expect(sentTo(a.email)).toHaveLength(1)
      expect(sentTo(a.email)[0][0].subject).toBe(`How did order #${oa.orderNumber} go?`)
      expect(sentTo(b.email)).toHaveLength(0)
      expect(sentTo(c.email)).toHaveLength(0)
      await prisma.product.update({ where: { id: product.id }, data: { status: 'ARCHIVED' } })
    })
  })

  // ─── customer preferences ─────────────────────────────────────────────────
  describe('customer notification preferences', () => {
    it('switches a category off and on; history shows only the customer’s own emails', async () => {
      const u = await makeUser({ tag: 'nt-prefs' })
      setSession(u)
      await notifyEmail({ key: 'order.shipped', dedupeKey: uniq(), to: u.email, content: { subject: 'zz your parcel', html: 'h' } })
      await notifyAdmin({ key: 'admin.order_stuck', dedupeKey: uniq(), email: { subject: 'zz owner only', html: 'h' } })

      let res = await prefsPatch(req('http://localhost/x', { method: 'PATCH', body: { category: 'back_in_stock', on: false } }))
      expect(res.status).toBe(200)
      let body = await res.json()
      expect(body.categories.find((c: { key: string }) => c.key === 'back_in_stock').on).toBe(false)
      expect((await prisma.communicationPreference.findUniqueOrThrow({ where: { userId: u.id } })).emailOptOuts).toEqual(['back_in_stock'])

      res = await prefsPatch(req('http://localhost/x', { method: 'PATCH', body: { category: 'back_in_stock', on: true } }))
      expect((await res.json()).categories.every((c: { on: boolean }) => c.on)).toBe(true)

      body = await (await prefsGet()).json()
      expect(body.history.map((h: { subject: string }) => h.subject)).toEqual(['zz your parcel'])

      expect((await prefsPatch(req('http://localhost/x', { method: 'PATCH', body: { category: 'zz_bad', on: false } }))).status).toBe(400)
      setSession(null)
      expect((await prefsGet()).status).toBe(401)
    })
  })
})
