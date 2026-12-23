import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { getTierBenefit } from '@/lib/tier-benefits'
import {
  MAX_AUTO_ATTEMPTS,
  brandLabel,
  last4Of,
  nextAttemptAt,
  nextTokens,
  outcomeUnknown,
  requestId,
} from '@/lib/quickbooks/core'
import { billingLive } from '@/lib/quickbooks/connection'
import { cardOffer } from '@/lib/membership-card'
import { GET as connectGET } from '@/app/api/admin/quickbooks/connect/route'
import { GET as callbackGET } from '@/app/api/admin/quickbooks/callback/route'
import { POST as disconnectPOST } from '@/app/api/admin/quickbooks/disconnect/route'
import { POST as retryPOST } from '@/app/api/admin/membership-billing/retry/route'
import { POST as subscribePOST } from '@/app/api/membership/subscribe/route'
import { POST as methodPOST } from '@/app/api/membership/payment-method/route'
import { POST as cancelPOST } from '@/app/api/membership/cancel/route'
import { POST as refundPOST } from '@/app/api/admin/orders/[id]/refund/route'
import { POST as markPaidPOST } from '@/app/api/admin/orders/[id]/mark-paid/route'
import { GET as cardCronGET } from '@/app/api/cron/membership-card-renewals/route'
import { GET as monthlyCronGET } from '@/app/api/cron/membership-monthly/route'
import { GET as overdueCronGET } from '@/app/api/cron/membership-overdue/route'
import MembershipPage from '@/app/(store)/membership/page'
import { startFakeIntuit } from '../../scripts/fake-intuit.mjs'
import { makeUser, params, req, setSession } from '../helpers'

/**
 * Membership card billing through QuickBooks Payments, end to end against the
 * real route handlers, a throwaway Postgres and a local fake Intuit
 * (scripts/fake-intuit.mjs): OAuth connect, card signup, renewals, declines
 * and retries, lost answers, refunds, switching to Zelle, cancel, disconnect —
 * and that none of it exists until QuickBooks is configured and connected.
 */

const mockedSend = vi.mocked(sendEmail)
const settle = () => new Promise((r) => setTimeout(r, 80))
const DAY = 86_400_000
const QBO_KEYS = ['QBO_CLIENT_ID', 'QBO_CLIENT_SECRET', 'QBO_ENC_KEY', 'QBO_ENV', 'QBO_TOKEN_URL', 'QBO_REVOKE_URL', 'QBO_API_BASE', 'QBO_PAYMENTS_BASE']

type Fake = Awaited<ReturnType<typeof startFakeIntuit>>
let fake: Fake
let admin: { id: string; email: string }

const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
const asUser = (u: { id: string; email: string }) => setSession(u)
const cron = (h: typeof cardCronGET, path: string) => h(req(path))
const cardCron = async () => (await cron(cardCronGET, '/api/cron/membership-card-renewals')).json()

const ENC_KEY = randomBytes(32).toString('base64')
function configure() {
  process.env.QBO_CLIENT_ID = 'fake-client-id'
  process.env.QBO_CLIENT_SECRET = 'fake-client-secret'
  process.env.QBO_ENC_KEY = ENC_KEY
  process.env.QBO_ENV = 'sandbox'
  process.env.QBO_TOKEN_URL = `${fake.url}/oauth2/v1/tokens/bearer`
  process.env.QBO_REVOKE_URL = `${fake.url}/v2/oauth2/tokens/revoke`
  process.env.QBO_API_BASE = fake.url
  process.env.QBO_PAYMENTS_BASE = fake.url
}
function unconfigure() {
  for (const k of QBO_KEYS) delete process.env[k]
}

/** What the browser does: the card goes to Intuit, a token comes back. */
async function tokenize(number = '4111111111111111') {
  const res = await fetch(`${fake.url}/quickbooks/v4/payments/tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ card: { number, expMonth: '09', expYear: '2031', cvc: '123', address: { postalCode: '85001' } } }),
  })
  const body = (await res.json()) as { value: string }
  return body.value
}

async function connectQuickBooks() {
  asAdmin()
  const start = await connectGET(req('/api/admin/quickbooks/connect'))
  expect(start.status).toBe(303)
  const consent = new URL(start.headers.get('location')!)
  expect(consent.origin).toBe('https://appcenter.intuit.com')
  expect(consent.searchParams.get('scope')).toBe('com.intuit.quickbooks.accounting com.intuit.quickbooks.payment')
  const state = consent.searchParams.get('state')!
  const back = await callbackGET(
    req(`/api/admin/quickbooks/callback?code=good-code&state=${state}&realmId=9130000000001`, { headers: { cookie: `qbo_oauth_state=${state}` } }),
  )
  expect(back.headers.get('location')).toContain('/admin/billing?quickbooks=connected')
}

async function memberOf(userId: string) {
  return prisma.membership.findUniqueOrThrow({ where: { userId } })
}

async function joinByCard(user: { id: string; email: string }, tier: 'CLUB' | 'PLUS' | 'PREMIUM', number?: string) {
  asUser(user)
  const cardToken = await tokenize(number)
  return subscribePOST(req('/api/membership/subscribe', { body: { tier, paymentMethod: 'card', cardToken } }))
}

const chargesFor = (rid: string) => fake.state().charges.filter((c: { requestId: string }) => c.requestId === rid)

beforeAll(async () => {
  fake = await startFakeIntuit(0)
  admin = await makeUser({ tag: 'qbo-admin', role: 'ADMIN' })
})
afterAll(async () => {
  unconfigure()
  await prisma.integrationToken.deleteMany({})
  await fake.stop()
})
beforeEach(() => mockedSend.mockClear())

describe('pure rules', () => {
  it('keeps the rotated refresh token and the old one when none is sent', () => {
    const now = new Date('2026-12-01T00:00:00Z')
    const a = nextTokens(null, { access_token: 'a1', refresh_token: 'r1', expires_in: 3600 }, now)!
    expect(a.refreshToken).toBe('r1')
    expect(a.accessExpiresAt.getTime()).toBe(now.getTime() + 3600_000)
    expect(nextTokens(a, { access_token: 'a2', refresh_token: 'r2' }, now)!.refreshToken).toBe('r2')
    expect(nextTokens(a, { access_token: 'a2' }, now)!.refreshToken).toBe('r1')
    expect(nextTokens(null, { access_token: 'a2' }, now)).toBeNull()
  })
  it('retries a decline on day 2 and 5, then stops', () => {
    const now = new Date('2026-12-01T00:00:00Z')
    expect(MAX_AUTO_ATTEMPTS).toBe(3)
    expect(nextAttemptAt(1, now)!.getTime() - now.getTime()).toBe(2 * DAY)
    expect(nextAttemptAt(2, now)!.getTime() - now.getTime()).toBe(3 * DAY)
    expect(nextAttemptAt(3, now)).toBeNull()
    expect(nextAttemptAt(0, now)).toBeNull()
  })
  it('treats no answer / 5xx / 408 / 429 as unknown, never as a decline', () => {
    expect(outcomeUnknown({ ok: false })).toBe(true)
    expect(outcomeUnknown({ ok: false, status: 503 })).toBe(true)
    expect(outcomeUnknown({ ok: false, status: 429 })).toBe(true)
    expect(outcomeUnknown({ ok: false, status: 400 })).toBe(false)
    expect(outcomeUnknown({ ok: true, status: 201 })).toBe(false)
  })
  it('builds Intuit-safe Request-Ids and card faces', () => {
    const id = requestId('vp', 'cm_abc:123/x', '2')
    expect(id).toMatch(/^[A-Za-z0-9-]{1,50}$/)
    expect(requestId('x'.repeat(80)).length).toBe(50)
    expect(last4Of('xxxxxxxxxxxx4242')).toBe('4242')
    expect(brandLabel('MC')).toBe('Mastercard')
    expect(brandLabel('AMEX')).toBe('American Express')
  })
})

describe('inert until configured and connected', () => {
  it('offers no card anywhere and Zelle works unchanged', async () => {
    unconfigure()
    expect(await billingLive()).toBe(false)
    expect(await cardOffer()).toBeNull()
    const page = (await MembershipPage()) as { props: { cardTokenUrl: string | null } }
    expect(page.props.cardTokenUrl).toBeNull()

    const u = await makeUser({ tag: 'qbo-inert' })
    asUser(u)
    const card = await subscribePOST(req('/api/membership/subscribe', { body: { tier: 'CLUB', paymentMethod: 'card', cardToken: 'tok-x' } }))
    expect(card.status).toBe(409)
    const zelle = await subscribePOST(req('/api/membership/subscribe', { body: { tier: 'CLUB' } }))
    expect(zelle.status).toBe(200)
    const body = await zelle.json()
    expect(body.orderNumber).toMatch(/^VP-/)
    const order = await prisma.order.findFirstOrThrow({ where: { orderNumber: body.orderNumber } })
    expect(order.paymentMethod).toBe('zelle')
    expect((await cardCron()).inert).toBe(true)
    expect(fake.state().calls).toHaveLength(0)
  })

  it('configured but not connected is still inert', async () => {
    configure()
    expect(await billingLive()).toBe(false)
    expect(await cardOffer()).toBeNull()
    expect((await cardCron()).inert).toBe(true)
  })
})

describe('admin connects QuickBooks', () => {
  it('refuses a callback whose state did not start here, and non-admins', async () => {
    configure()
    asAdmin()
    const r = await callbackGET(req('/api/admin/quickbooks/callback?code=good-code&state=forged&realmId=1', { headers: { cookie: 'qbo_oauth_state=other' } }))
    expect(r.headers.get('location')).toContain('quickbooks=refused')
    expect(await prisma.integrationToken.count()).toBe(0)
    setSession(null)
    expect((await connectGET(req('/api/admin/quickbooks/connect'))).status).toBe(403)
  })

  it('connects, seals the tokens and goes live', async () => {
    configure()
    await connectQuickBooks()
    const row = await prisma.integrationToken.findUniqueOrThrow({ where: { provider: 'quickbooks' } })
    expect(row.realmId).toBe('9130000000001')
    expect(row.companyName).toBe('Fake Vitality Co')
    expect(row.sealed).toMatch(/^v1:/)
    expect(row.sealed).not.toContain('acc-')
    expect(row.sealed).not.toContain('ref-')
    expect(await billingLive()).toBe(true)
    expect((await cardOffer())?.tokenUrl).toBe(`${fake.url}/quickbooks/v4/payments/tokens`)
    const page = (await MembershipPage()) as { props: { cardTokenUrl: string | null } }
    expect(page.props.cardTokenUrl).toBe(`${fake.url}/quickbooks/v4/payments/tokens`)
    expect(await prisma.auditLog.count({ where: { action: 'quickbooks.connect' } })).toBeGreaterThan(0)
  })

  it('refreshes an expired access token and keeps the rotated refresh token', async () => {
    const before = await prisma.integrationToken.findUniqueOrThrow({ where: { provider: 'quickbooks' } })
    await fetch(`${fake.url}/__expire-access`, { method: 'POST' })
    // Force the stored expiry into the past too, as an hour passing would.
    await prisma.integrationToken.update({ where: { provider: 'quickbooks' }, data: { accessExpiresAt: new Date(Date.now() - 1000) } })
    const r = await cardCron()
    expect(r.inert).toBe(false)
    const after = await prisma.integrationToken.findUniqueOrThrow({ where: { provider: 'quickbooks' } })
    expect(after.sealed).not.toBe(before.sealed)
    expect(after.version).toBe(before.version + 1)
    expect(after.accessExpiresAt.getTime()).toBeGreaterThan(Date.now())
  })
})

describe('card signup', () => {
  let user: { id: string; email: string }

  it('charges the tier price from the database and activates through the paid-cycle path', async () => {
    user = await makeUser({ tag: 'qbo-join' })
    const plus = await getTierBenefit('PLUS')
    const res = await joinByCard(user, 'PLUS')
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.paid).toBe(true)
    expect(body.total).toBe(plus.monthlyPriceCents)
    await settle()

    const m = await memberOf(user.id)
    expect(m.status).toBe('ACTIVE')
    expect(m.tier).toBe('PLUS')
    expect(m.paymentProvider).toBe('quickbooks')
    expect(m.cardLast4).toBe('1111')
    expect(m.cardBrand).toBe('Visa')
    expect(m.cardExpMonth).toBe(9)
    expect(m.paymentConfirmedAt).not.toBeNull()
    expect(m.freePeptideCreditsThisPeriod).toBe(plus.freePeptideCreditsPerPeriod)
    expect(m.freeSuppliesClaimedThisPeriod).toBe(false)
    expect(Math.abs(m.renewsAt!.getTime() - (Date.now() + 30 * DAY))).toBeLessThan(60_000)
    expect(m.pendingInvoiceOrderId).toBeNull()

    const order = await prisma.order.findFirstOrThrow({ where: { orderNumber: body.orderNumber } })
    expect(order.paymentStatus).toBe('PAID')
    expect(order.paymentMethod).toBe('card')
    expect(order.paymentId).toMatch(/^qbo_ch-/)
    const charges = await prisma.membershipCharge.findMany({ where: { orderId: order.id } })
    expect(charges).toHaveLength(1)
    expect(charges[0].status).toBe('captured')
    expect(charges[0].trigger).toBe('signup')

    // Intuit was charged the exact tier price, once.
    const fc = chargesFor(charges[0].requestId)
    expect(fc).toHaveLength(1)
    expect(fc[0].amount).toBe((plus.monthlyPriceCents / 100).toFixed(2))

    // In the books: a sales receipt for this invoice, linked to the charge.
    const sr = fake.state().salesReceipts.filter((r: { DocNumber: string }) => r.DocNumber === order.orderNumber)
    expect(sr).toHaveLength(1)
    expect(sr[0].TxnSource).toBe('IntuitPayment')
    expect(sr[0].CreditCardPayment.CreditChargeResponse.CCTransId).toBe(charges[0].chargeId)
    expect(sr[0].CustomerRef.value).toBe(m.qboCustomerId)
    expect(sr[0].Line[0].Amount).toBe(plus.monthlyPriceCents / 100)
    expect(charges[0].salesReceiptId).toBe(sr[0].Id)

    // Emails: welcome + card receipt; never the Zelle "payment received".
    const subjects = mockedSend.mock.calls.filter((c) => c[0].to === user.email).map((c) => c[0].subject)
    expect(subjects.some((s) => /^Receipt: .* membership — \$/.test(s))).toBe(true)
    expect(await prisma.notificationLog.count({ where: { key: 'membership.activated', dedupeKey: order.id } })).toBe(1)
    expect(await prisma.notificationLog.count({ where: { key: 'order.payment_received', dedupeKey: order.id } })).toBe(0)
    expect(await prisma.notificationLog.count({ where: { key: 'membership.invoice', dedupeKey: order.id } })).toBe(0)
  })

  it('never stores the card number', async () => {
    const rows = await prisma.$queryRawUnsafe<{ hit: number }[]>(
      `SELECT count(*)::int AS hit FROM (
         SELECT row_to_json(m)::text AS t FROM memberships m
         UNION ALL SELECT row_to_json(c)::text FROM membership_charges c
         UNION ALL SELECT row_to_json(o)::text FROM orders o
         UNION ALL SELECT row_to_json(a)::text FROM audit_logs a
         UNION ALL SELECT row_to_json(n)::text FROM notification_logs n
       ) x WHERE t LIKE '%4111111111111111%' OR t LIKE '%4000000000000002%'`,
    )
    expect(rows[0].hit).toBe(0)
  })

  it('a declined card at signup leaves the invoice open; a good card then pays that same invoice', async () => {
    const u = await makeUser({ tag: 'qbo-signup-decline' })
    const bad = await joinByCard(u, 'CLUB', '4000000000000002')
    expect(bad.status).toBe(402)
    const badBody = await bad.json()
    expect(badBody.error).toMatch(/declined/i)
    await settle()
    let m = await memberOf(u.id)
    expect(m.status).toBe('PENDING_PAYMENT')
    expect(m.cardFailures).toBe(0) // signup declines are shown on screen, not counted for renewals
    const inv = await prisma.order.findUniqueOrThrow({ where: { id: m.pendingInvoiceOrderId! } })
    expect(inv.paymentStatus).toBe('UNPAID')
    expect(await prisma.notificationLog.count({ where: { key: 'membership.card_declined', dedupeKey: inv.id } })).toBe(0)

    const good = await joinByCard(u, 'CLUB')
    expect(good.status).toBe(200)
    expect((await good.json()).orderNumber).toBe(inv.orderNumber)
    m = await memberOf(u.id)
    expect(m.status).toBe('ACTIVE')
    expect(await prisma.order.count({ where: { userId: u.id, notes: { startsWith: 'MEMBERSHIP:' } } })).toBe(1)
    expect(await prisma.membershipCharge.count({ where: { orderId: inv.id } })).toBe(2)
  })

  it('two signups at once take one charge', async () => {
    const u = await makeUser({ tag: 'qbo-double-click' })
    asUser(u)
    const [t1, t2] = [await tokenize(), await tokenize()]
    const rs = await Promise.all(
      [t1, t2].map((cardToken) => subscribePOST(req('/api/membership/subscribe', { body: { tier: 'CLUB', paymentMethod: 'card', cardToken } }))),
    )
    expect(rs.map((r) => r.status).sort()).toContain(200)
    const orders = await prisma.order.findMany({ where: { userId: u.id, paymentStatus: 'PAID' } })
    expect(orders).toHaveLength(1)
    const captured = await prisma.membershipCharge.count({ where: { membership: { userId: u.id }, status: 'captured' } })
    expect(captured).toBe(1)
  })
})

describe('renewals', () => {
  let user: { id: string; email: string }
  beforeAll(async () => {
    configure()
    if (!(await billingLive())) await connectQuickBooks()
    user = await makeUser({ tag: 'qbo-renew' })
    expect((await joinByCard(user, 'PREMIUM')).status).toBe(200)
  })
  const due = (daysAgo = 0) =>
    prisma.membership.update({ where: { userId: user.id }, data: { renewsAt: new Date(Date.now() - daysAgo * DAY - 1000) } })

  it('membership-monthly sends card members no Zelle invoice', async () => {
    await prisma.membership.update({ where: { userId: user.id }, data: { renewsAt: new Date(Date.now() + DAY) } })
    const before = await prisma.order.count({ where: { userId: user.id } })
    const r = await (await cron(monthlyCronGET, '/api/cron/membership-monthly')).json()
    expect(r.results.find((x: { email: string }) => x.email === user.email)?.status).toBe('skipped')
    expect(await prisma.order.count({ where: { userId: user.id } })).toBe(before)
  })

  it('charges once per cycle even with concurrent runs, and pushes renewsAt once', async () => {
    await due()
    const credits = (await getTierBenefit('PREMIUM')).freePeptideCreditsPerPeriod
    await prisma.membership.update({ where: { userId: user.id }, data: { freePeptidesUsedThisPeriod: 2, freeSuppliesClaimedThisPeriod: true } })
    const runs = await Promise.all([cardCron(), cardCron(), cardCron()])
    expect(runs.reduce((s, r) => s + r.charged, 0)).toBe(1)
    const m = await memberOf(user.id)
    expect(m.renewsAt!.getTime()).toBeGreaterThan(Date.now() + 29 * DAY)
    expect(m.freePeptidesUsedThisPeriod).toBe(0)
    expect(m.freeSuppliesClaimedThisPeriod).toBe(false)
    expect(m.freePeptideCreditsThisPeriod).toBe(credits)
    const paid = await prisma.order.findMany({ where: { userId: user.id, paymentStatus: 'PAID' } })
    expect(paid).toHaveLength(2)
    // Run again: nothing due, nothing charged.
    const again = await cardCron()
    expect(again.charged).toBe(0)
    expect(await prisma.membershipCharge.count({ where: { membership: { userId: user.id }, status: 'captured' } })).toBe(2)
  })

  it('a lost answer is replayed with the same Request-Id: one charge at Intuit', async () => {
    await due()
    await fetch(`${fake.url}/__lose-next-charge`, { method: 'POST' })
    const first = await cardCron()
    expect(first.unknown).toBe(1)
    let m = await memberOf(user.id)
    const inv = await prisma.order.findUniqueOrThrow({ where: { id: m.pendingInvoiceOrderId! } })
    expect(inv.paymentStatus).toBe('UNPAID')
    const row = await prisma.membershipCharge.findFirstOrThrow({ where: { orderId: inv.id } })
    expect(row.status).toBe('unknown')
    expect(chargesFor(row.requestId)).toHaveLength(1)

    const second = await cardCron()
    expect(second.charged).toBe(1)
    expect(chargesFor(row.requestId)).toHaveLength(1)
    expect(await prisma.membershipCharge.count({ where: { orderId: inv.id } })).toBe(1)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: inv.id } })).paymentStatus).toBe('PAID')
    m = await memberOf(user.id)
    expect(m.pendingInvoiceOrderId).toBeNull()
  })

  it('a decline is retried on schedule, then left to the overdue process; a new card pays it', async () => {
    const m0 = await memberOf(user.id)
    fake.state().cards[m0.cardId!].decline = true
    await due()
    const r1 = await cardCron()
    expect(r1.declined).toBe(1)
    await settle()
    let m = await memberOf(user.id)
    expect(m.status).toBe('ACTIVE') // benefits stay on through the grace
    expect(m.cardFailures).toBe(1)
    expect(m.nextCardAttemptAt!.getTime() - Date.now()).toBeGreaterThan(1.9 * DAY)
    const invId = m.pendingInvoiceOrderId!
    expect(await prisma.notificationLog.count({ where: { key: 'membership.card_declined', dedupeKey: invId } })).toBe(1)

    // Not due again yet.
    expect((await cardCron()).declined).toBe(0)
    // Attempt 2 and 3 when their dates come.
    for (const n of [2, 3]) {
      await prisma.membership.update({ where: { id: m.id }, data: { nextCardAttemptAt: new Date(Date.now() - 1000) } })
      expect((await cardCron()).declined).toBe(1)
      expect((await memberOf(user.id)).cardFailures).toBe(n)
    }
    await settle()
    expect(await prisma.adminNotification.count({ where: { entityId: m.id, title: { startsWith: 'Card renewal failed' } } })).toBe(1)
    // No more automatic attempts.
    await prisma.membership.update({ where: { id: m.id }, data: { nextCardAttemptAt: new Date(Date.now() - 1000) } })
    expect((await cardCron()).declined).toBe(0)
    expect(await prisma.membershipCharge.count({ where: { orderId: invId } })).toBe(3)
    // Only one "declined" email for the invoice.
    expect(await prisma.notificationLog.count({ where: { key: 'membership.card_declined', dedupeKey: invId } })).toBe(1)

    // The overdue cron chases it, naming the card.
    await prisma.membership.update({ where: { id: m.id }, data: { renewsAt: new Date(Date.now() - 5 * DAY) } })
    mockedSend.mockClear()
    await cron(overdueCronGET, '/api/cron/membership-overdue')
    await settle()
    const overdue = mockedSend.mock.calls.find((c) => c[0].to === user.email)
    expect(overdue?.[0].text).toMatch(/Visa ending 1111 did not go through/)

    // Admin retry on the declining card: declined, audit-logged.
    asAdmin()
    const retry = await retryPOST(req('/api/admin/membership-billing/retry', { body: { membershipId: m.id } }))
    expect(retry.status).toBe(402)
    expect(await prisma.auditLog.count({ where: { action: 'membership.card_retry', entityId: m.id } })).toBe(1)

    // The member enters a new card: charged straight away, membership current.
    asUser(user)
    const upd = await methodPOST(req('/api/membership/payment-method', { body: { method: 'card', cardToken: await tokenize('5555555555554444') } }))
    const ub = await upd.json()
    expect(upd.status).toBe(200)
    expect(ub.charged).toBe(true)
    m = await memberOf(user.id)
    expect(m.cardLast4).toBe('4444')
    expect(m.cardFailures).toBe(0)
    expect(m.nextCardAttemptAt).toBeNull()
    expect(m.pendingInvoiceOrderId).toBeNull()
    expect((await prisma.order.findUniqueOrThrow({ where: { id: invId } })).paymentStatus).toBe('PAID')
    expect(fake.state().cards[m0.cardId!].deleted).toBe(true) // old card removed from the customer
  })

  it('admin retry charges a member whose card works again', async () => {
    const m = await memberOf(user.id)
    fake.state().cards[m.cardId!].decline = true
    await due()
    expect((await cardCron()).declined).toBe(1)
    fake.state().cards[m.cardId!].decline = false
    asAdmin()
    const r = await retryPOST(req('/api/admin/membership-billing/retry', { body: { membershipId: m.id } }))
    expect(r.status).toBe(200)
    expect((await memberOf(user.id)).pendingInvoiceOrderId).toBeNull()
    setSession(null)
    expect((await retryPOST(req('/api/admin/membership-billing/retry', { body: { membershipId: m.id } }))).status).toBe(403)
  })
})

describe('refunds from admin', () => {
  it('refunds part, then the rest, through QuickBooks Payments — once per request, audit-logged, booked', async () => {
    configure()
    if (!(await billingLive())) await connectQuickBooks()
    const u = await makeUser({ tag: 'qbo-refund' })
    const join = await (await joinByCard(u, 'PLUS')).json()
    const order = await prisma.order.findFirstOrThrow({ where: { orderNumber: join.orderNumber } })
    asAdmin()
    const r1 = await refundPOST(
      req(`/api/admin/orders/${order.id}/refund`, { body: { amount: 5000, reason: 'ZZ partial', refundMethod: 'original' } }),
      params({ id: order.id }),
    )
    expect(r1.status).toBe(200)
    const b1 = await r1.json()
    expect(b1.refundRef).toMatch(/^qbo_refund_rf-/)
    expect(b1.order.paymentStatus).toBe('PARTIALLY_REFUNDED')
    const chargeId = order.paymentId!.replace('qbo_', '')
    expect(fake.state().refunds.filter((r: { chargeId: string }) => r.chargeId === chargeId)).toHaveLength(1)
    expect(fake.state().refunds[fake.state().refunds.length - 1].amount).toBe('50.00')

    const rest = order.total - 5000
    const r2 = await refundPOST(
      req(`/api/admin/orders/${order.id}/refund`, { body: { amount: rest, reason: 'ZZ rest', refundMethod: 'original' } }),
      params({ id: order.id }),
    )
    expect(r2.status).toBe(200)
    expect((await r2.json()).order.paymentStatus).toBe('REFUNDED')
    const ch = await prisma.membershipCharge.findFirstOrThrow({ where: { orderId: order.id, status: 'refunded' } })
    expect(ch.refundedCents).toBe(order.total)
    expect(fake.state().refundReceipts.filter((r: { DocNumber: string }) => r.DocNumber.startsWith(order.orderNumber))).toHaveLength(2)
    expect(await prisma.auditLog.count({ where: { action: 'order.refund', entityId: order.id } })).toBe(2)

    // Nothing left: the route's cap refuses before QuickBooks is asked.
    const before = fake.state().refunds.length
    const r3 = await refundPOST(
      req(`/api/admin/orders/${order.id}/refund`, { body: { amount: 100, reason: 'ZZ over', refundMethod: 'original' } }),
      params({ id: order.id }),
    )
    expect(r3.status).toBe(400)
    expect(fake.state().refunds.length).toBe(before)
  })
})

describe('member switches method, cancels', () => {
  it('Zelle: no card charge, Zelle renewal invoice; back to the saved card in one tap', async () => {
    configure()
    if (!(await billingLive())) await connectQuickBooks()
    const u = await makeUser({ tag: 'qbo-switch' })
    expect((await joinByCard(u, 'CLUB')).status).toBe(200)
    asUser(u)
    const z = await methodPOST(req('/api/membership/payment-method', { body: { method: 'zelle' } }))
    expect(z.status).toBe(200)
    let m = await memberOf(u.id)
    expect(m.paymentProvider).toBe('zelle')
    expect(m.cardId).not.toBeNull()

    await prisma.membership.update({ where: { id: m.id }, data: { renewsAt: new Date(Date.now() - 1000) } })
    const run = await cardCron()
    expect(run.results.some((x: { membershipId: string }) => x.membershipId === m.id)).toBe(false)
    await cron(monthlyCronGET, '/api/cron/membership-monthly')
    m = await memberOf(u.id)
    const zinv = await prisma.order.findUniqueOrThrow({ where: { id: m.pendingInvoiceOrderId! } })
    expect(zinv.paymentMethod).toBe('zelle')
    expect(zinv.paymentStatus).toBe('UNPAID')

    // Back to the card on file: the due invoice is charged at once.
    const c = await methodPOST(req('/api/membership/payment-method', { body: { method: 'card' } }))
    expect(c.status).toBe(200)
    expect((await c.json()).charged).toBe(true)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: zinv.id } })).paymentStatus).toBe('PAID')
  })

  it('Zelle mark-paid still activates a card-capable member exactly as before', async () => {
    const u = await makeUser({ tag: 'qbo-zelle-still' })
    asUser(u)
    const b = await (await subscribePOST(req('/api/membership/subscribe', { body: { tier: 'CLUB', paymentMethod: 'zelle' } }))).json()
    const o = await prisma.order.findFirstOrThrow({ where: { orderNumber: b.orderNumber } })
    asAdmin()
    expect((await markPaidPOST(req(`/api/admin/orders/${o.id}/mark-paid`, { method: 'POST' }), params({ id: o.id }))).status).toBe(200)
    expect((await memberOf(u.id)).status).toBe('ACTIVE')
    expect(await prisma.membershipCharge.count({ where: { orderId: o.id } })).toBe(0)
  })

  it('cancel stops future charges', async () => {
    const u = await makeUser({ tag: 'qbo-cancel' })
    expect((await joinByCard(u, 'CLUB')).status).toBe(200)
    asUser(u)
    const m = await memberOf(u.id)
    expect((await cancelPOST(req('/api/membership/cancel', { body: { membershipId: m.id } }))).status).toBe(200)
    await prisma.membership.update({ where: { id: m.id }, data: { renewsAt: new Date(Date.now() - 1000) } })
    const before = fake.state().charges.length
    const run = await cardCron()
    expect(run.results.some((x: { membershipId: string }) => x.membershipId === m.id)).toBe(false)
    expect(fake.state().charges.length).toBe(before)
    expect((await methodPOST(req('/api/membership/payment-method', { body: { method: 'card' } }))).status).toBe(404)
  })
})

describe('disconnect', () => {
  it('takes card payment off the site; card members fall back to Zelle invoices', async () => {
    configure()
    if (!(await billingLive())) await connectQuickBooks()
    const u = await makeUser({ tag: 'qbo-disconnect' })
    expect((await joinByCard(u, 'CLUB')).status).toBe(200)
    asAdmin()
    expect((await disconnectPOST()).status).toBe(200)
    expect(await billingLive()).toBe(false)
    expect(await cardOffer()).toBeNull()
    expect(fake.state().revoked.length).toBeGreaterThan(0)
    expect(await prisma.auditLog.count({ where: { action: 'quickbooks.disconnect' } })).toBeGreaterThan(0)

    await prisma.membership.update({ where: { userId: u.id }, data: { renewsAt: new Date(Date.now() + DAY) } })
    await cron(monthlyCronGET, '/api/cron/membership-monthly')
    const m = await memberOf(u.id)
    const inv = await prisma.order.findUniqueOrThrow({ where: { id: m.pendingInvoiceOrderId! } })
    expect(inv.paymentMethod).toBe('zelle')
    expect((await cardCron()).inert).toBe(true)
    asUser(u)
    expect((await methodPOST(req('/api/membership/payment-method', { body: { method: 'card' } }))).status).toBe(409)
  })
})
