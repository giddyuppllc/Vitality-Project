import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { confirmOrderPayment, MEMBERSHIP_NOTE_PREFIX } from '@/lib/order-payment'
import { notifyAdmin, notifyEmail } from '@/lib/notify'
import { membershipCardCharged, membershipCardDeclined } from '@/lib/email-templates'
import { getTierLabels } from '@/lib/tier-benefits'
import { tierPlanName } from '@/lib/membership-tiers'
import { logAudit } from '@/lib/audit'
import { accessToken, billingLive, cardTokenUrl, paymentsCall } from '@/lib/quickbooks/connection'
import { bookCharge, bookRefund, findOrMakeCustomer } from '@/lib/quickbooks/books'
import { createMembershipInvoice, type PaidTierKey } from '@/lib/membership-invoice'
import {
  brandLabel,
  last4Of,
  MAX_ATTEMPTS_PER_INVOICE,
  MAX_AUTO_ATTEMPTS,
  nextAttemptAt,
  outcomeUnknown,
  paymentsAmount,
  requestId,
  STALE_PENDING_MS,
} from '@/lib/quickbooks/core'

/**
 * Membership billing by card through QuickBooks Payments, beside Zelle.
 *
 *   card      The browser sends the card straight to Intuit and gets a one-time
 *             token (the number never reaches this server, its database or its
 *             logs). Here the token becomes a card on file on the member's
 *             QuickBooks customer; only Intuit's ids, the brand, last 4 and
 *             expiry are kept.
 *   charge    Every charge is on a membership invoice Order — the same Order the
 *             Zelle flow raises — and a captured charge is finished by
 *             confirmOrderPayment(), the one paid-cycle path: activation or
 *             renewal, credits reset, free supplies, renewsAt, welcome emails.
 *   renew     Daily cron: an ACTIVE card member whose renewsAt has passed gets a
 *             renewal invoice and a charge. A decline is retried 2 and 5 days
 *             later (MAX_AUTO_ATTEMPTS in all), each attempt its own Request-Id.
 *             No answer is NOT a decline: the card may have been charged, so the
 *             same attempt is replayed with the same Request-Id. Meanwhile the
 *             unpaid invoice is in the existing overdue process
 *             (cron/membership-overdue: reminders, then pause at 14 days).
 *   books     Each captured charge is written to QuickBooks as a SalesReceipt.
 *
 * No double charge: MembershipCharge (orderId, attempt) and requestId are
 * unique, a captured invoice is claimed UNPAID → PAID exactly once, and a short
 * per-membership lease (cardLockUntil) keeps two card operations for one
 * member from running at the same time.
 */

export const CARD_PROVIDER = 'quickbooks'
const LEASE_MS = 2 * 60_000

export type CardFace = { brand: string | null; last4: string | null; expMonth: number | null; expYear: number | null }

export const cardLabel = (m: { cardBrand: string | null; cardLast4: string | null }) =>
  m.cardLast4 ? `${brandLabel(m.cardBrand)} ending ${m.cardLast4}` : 'card on file'

/** What the pages need to offer card payment, or null when card billing is inert. */
export async function cardOffer(): Promise<{ tokenUrl: string } | null> {
  return (await billingLive()) ? { tokenUrl: cardTokenUrl() } : null
}

/* ── the per-membership lease ─────────────────────────────────────────── */

export class CardBusyError extends Error {
  constructor() {
    super('A payment for this membership is already being processed. Give it a minute, then refresh.')
    this.name = 'CardBusyError'
  }
}

export async function withCardLease<T>(membershipId: string, work: () => Promise<T>): Promise<T> {
  const now = new Date()
  const { count } = await prisma.membership.updateMany({
    where: { id: membershipId, OR: [{ cardLockUntil: null }, { cardLockUntil: { lt: now } }] },
    data: { cardLockUntil: new Date(now.getTime() + LEASE_MS) },
  })
  if (count !== 1) throw new CardBusyError()
  try {
    return await work()
  } finally {
    await prisma.membership.update({ where: { id: membershipId }, data: { cardLockUntil: null } }).catch(() => undefined)
  }
}

/* ── card on file ─────────────────────────────────────────────────────── */

type QboCard = { id?: string; number?: string; cardType?: string; expMonth?: string | number; expYear?: string | number }

export type SaveCardResult = { ok: true; card: CardFace } | { ok: false; why: string; status: number }

/**
 * Turn Intuit's one-time card token into a card on file for this member (the
 * QuickBooks customer is found or made first). Replaces any previous card.
 * Call inside withCardLease.
 */
export async function saveCardFromToken(membershipId: string, cardToken: string): Promise<SaveCardResult> {
  const token = String(cardToken ?? '').trim()
  if (!token || token.length > 200) return { ok: false, why: 'Card details missing. Enter your card again.', status: 400 }
  const m = await prisma.membership.findUnique({
    where: { id: membershipId },
    include: { user: { select: { name: true, email: true } } },
  })
  if (!m) return { ok: false, why: 'Membership not found', status: 404 }
  let customerId = m.qboCustomerId
  if (!customerId) {
    const c = await findOrMakeCustomer({ name: m.user.name, email: m.user.email })
    if (!c.ok) {
      console.error('[membership-card] QuickBooks customer failed:', c.why)
      return { ok: false, why: "We couldn't set up card payment just now. Try again in a minute, or pay by Zelle.", status: 502 }
    }
    customerId = c.body.id
    await prisma.membership.update({ where: { id: m.id }, data: { qboCustomerId: customerId } })
  }
  // The token is single-use, so the same token is the same card: a retried
  // request replays rather than making a second card.
  const tokenKey = createHash('sha256').update(token).digest('hex').slice(0, 20)
  const card = await paymentsCall<QboCard>(
    'POST',
    `/quickbooks/v4/customers/${encodeURIComponent(customerId)}/cards/createFromToken`,
    { value: token },
    requestId('vpcard', tokenKey),
  )
  if (!card.ok || !card.body.id) {
    console.error('[membership-card] save card failed:', card.ok ? 'no card id' : card.why)
    return { ok: false, why: "That card couldn't be saved. Check the details and try again.", status: 402 }
  }
  const face: CardFace = {
    brand: card.body.cardType ? String(card.body.cardType).slice(0, 40) : null,
    last4: last4Of(card.body.number),
    expMonth: Number(card.body.expMonth) || null,
    expYear: Number(card.body.expYear) || null,
  }
  const oldCard = m.cardId
  await prisma.membership.update({
    where: { id: m.id },
    data: {
      cardId: card.body.id,
      cardBrand: face.brand,
      cardLast4: face.last4,
      cardExpMonth: face.expMonth,
      cardExpYear: face.expYear,
      // A new card starts a fresh automatic-retry schedule.
      cardFailures: 0,
      nextCardAttemptAt: null,
      lastCardError: null,
    },
  })
  if (oldCard && oldCard !== card.body.id) {
    // Best-effort: the old card is no longer used either way.
    void paymentsCall(
      'DELETE',
      `/quickbooks/v4/customers/${encodeURIComponent(customerId)}/cards/${encodeURIComponent(oldCard)}`,
      undefined,
      requestId('vpcarddel', oldCard),
    ).catch(() => undefined)
  }
  return { ok: true, card: face }
}

/* ── charging an invoice ──────────────────────────────────────────────── */

export type ChargeTrigger = 'signup' | 'renewal' | 'card_update' | 'admin_retry'

export type ChargeOutcome =
  | { ok: true; alreadyPaid?: boolean; chargeId: string | null; orderId: string }
  | { ok: false; reason: 'declined' | 'unknown' | 'in_flight' | 'no_card' | 'not_payable' | 'limit' | 'error'; why: string; status: number }

type PaymentsCharge = { id?: string; status?: string }

const CUSTOMER_WHY = {
  declined: 'Your card was declined. Check the details or try another card.',
  unknown: "We couldn't confirm the payment just now. Wait a minute and refresh before trying again.",
  in_flight: 'A payment for this membership is already being processed. Give it a minute, then refresh.',
}

/**
 * Charge one unpaid membership invoice to the member's card on file and, on
 * capture, run the paid-cycle path. Call inside withCardLease.
 */
export async function chargeMembershipInvoice(
  orderId: string,
  opts: { trigger: ChargeTrigger; actor?: { userId?: string | null; userEmail?: string | null } | null },
): Promise<ChargeOutcome> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, orderNumber: true, total: true, paymentStatus: true, status: true, notes: true, email: true },
  })
  if (!order?.notes?.startsWith(MEMBERSHIP_NOTE_PREFIX)) {
    return { ok: false, reason: 'not_payable', why: 'Not a membership invoice', status: 404 }
  }
  const membershipId = order.notes.split(':')[1]
  const m = await prisma.membership.findUnique({ where: { id: membershipId } })
  if (!m) return { ok: false, reason: 'not_payable', why: 'Membership not found', status: 404 }

  const latest = await prisma.membershipCharge.findFirst({ where: { orderId }, orderBy: { attempt: 'desc' } })
  // Captured before but the paid-cycle step never finished (crash): finish it now.
  if (latest?.status === 'captured') return finishCaptured(latest.id, opts)
  if (order.paymentStatus === 'PAID') return { ok: true, alreadyPaid: true, chargeId: null, orderId }
  if ((order.paymentStatus !== 'UNPAID' && order.paymentStatus !== 'FAILED') || order.status === 'CANCELLED') {
    return { ok: false, reason: 'not_payable', why: `This invoice is ${order.paymentStatus.toLowerCase()} and can't be charged.`, status: 409 }
  }
  if (order.total <= 0) return { ok: false, reason: 'not_payable', why: 'Nothing to charge on this invoice.', status: 409 }

  // Which attempt is this? A lost answer (unknown, or pending past the stale
  // window) is replayed under the same Request-Id; a fresh pending is in flight.
  let row: { id: string; requestId: string; cardId: string; amountCents: number; attempt: number }
  const stale = latest && latest.status === 'pending' && Date.now() - latest.updatedAt.getTime() > STALE_PENDING_MS
  if (latest && (latest.status === 'unknown' || stale)) {
    row = latest
    await prisma.membershipCharge.update({ where: { id: latest.id }, data: { status: 'pending' } })
  } else if (latest?.status === 'pending') {
    return { ok: false, reason: 'in_flight', why: CUSTOMER_WHY.in_flight, status: 409 }
  } else {
    if (!m.cardId) return { ok: false, reason: 'no_card', why: 'There is no card on file. Add a card first.', status: 409 }
    const attempt = (latest?.attempt ?? 0) + 1
    if (attempt > MAX_ATTEMPTS_PER_INVOICE) {
      return { ok: false, reason: 'limit', why: 'Too many attempts on this invoice. Please contact us, or pay by Zelle.', status: 429 }
    }
    try {
      row = await prisma.membershipCharge.create({
        data: {
          membershipId: m.id,
          orderId,
          attempt,
          requestId: requestId('vp', order.id, String(attempt)),
          trigger: opts.trigger,
          amountCents: order.total,
          cardId: m.cardId,
          status: 'pending',
        },
      })
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return { ok: false, reason: 'in_flight', why: CUSTOMER_WHY.in_flight, status: 409 }
      }
      throw err
    }
  }

  const tierNames = await getTierLabels()
  const tier = order.notes.split(':')[2] ?? m.tier
  const planLabel = tierPlanName(tier, tierNames)
  const r = await paymentsCall<PaymentsCharge>(
    'POST',
    '/quickbooks/v4/payments/charges',
    {
      amount: paymentsAmount(row.amountCents),
      currency: 'USD',
      cardOnFile: row.cardId,
      capture: true,
      context: { isEcommerce: true, mobile: false },
      description: `${planLabel} membership ${order.orderNumber}`.slice(0, 100),
    },
    row.requestId,
  )

  if (r.ok && r.body.status === 'CAPTURED' && r.body.id) {
    await prisma.membershipCharge.update({
      where: { id: row.id },
      data: { status: 'captured', chargeId: r.body.id, message: null },
    })
    return finishCaptured(row.id, opts)
  }

  if (outcomeUnknown(r)) {
    const why = r.ok ? 'no status' : r.why
    await prisma.membershipCharge.update({ where: { id: row.id }, data: { status: 'unknown', message: why.slice(0, 1000) } })
    console.error(`[membership-card] ${m.id}: outcome unknown on ${order.orderNumber} (${why}) — will replay the same Request-Id`)
    return { ok: false, reason: 'unknown', why: CUSTOMER_WHY.unknown, status: 502 }
  }

  // A definite no: the card refused (DECLINED) or Payments rejected the call.
  const message = r.ok ? `Payments status ${r.body.status ?? 'unknown'}` : r.why
  await prisma.membershipCharge.update({
    where: { id: row.id },
    data: { status: 'declined', chargeId: r.ok ? (r.body.id ?? null) : null, message: message.slice(0, 1000) },
  })
  // Only renewal attempts count toward the automatic retry schedule; a
  // decline the member sees on screen (signup, card update) just records it.
  const counts = opts.trigger === 'renewal' || opts.trigger === 'admin_retry'
  const failures = counts ? m.cardFailures + 1 : m.cardFailures
  const now = new Date()
  const retryAt = counts ? nextAttemptAt(failures, now) : m.nextCardAttemptAt
  await prisma.membership.update({
    where: { id: m.id },
    data: { cardFailures: failures, lastCardError: message.slice(0, 500), nextCardAttemptAt: retryAt },
  })
  if (opts.trigger === 'renewal' || opts.trigger === 'admin_retry') {
    const user = await prisma.user.findUnique({ where: { id: m.userId }, select: { name: true } })
    void notifyEmail({
      key: 'membership.card_declined',
      dedupeKey: order.id,
      to: order.email,
      userId: m.userId,
      content: () =>
        membershipCardDeclined({
          name: user?.name?.split(' ')[0] ?? 'there',
          planLabel,
          amountCents: row.amountCents,
          cardLabel: cardLabel(m),
          retryOn: retryAt,
        }),
    })
  }
  if (opts.trigger === 'renewal' && failures >= MAX_AUTO_ATTEMPTS) {
    const user = await prisma.user.findUnique({ where: { id: m.userId }, select: { name: true, email: true } })
    void notifyAdmin({
      key: 'admin.membership_card_failed',
      dedupeKey: order.id,
      inapp: {
        type: 'MEMBERSHIP',
        title: `Card renewal failed: ${user?.name ?? user?.email ?? 'a member'}`,
        body: `${planLabel} renewal ${order.orderNumber}: ${failures} card attempts declined. The member is in the overdue process; retry from Billing once they update their card.`,
        link: '/admin/billing',
        entityType: 'Membership',
        entityId: m.id,
      },
    })
  }
  return { ok: false, reason: 'declined', why: CUSTOMER_WHY.declined, status: 402 }
}

/** A captured charge: run the paid-cycle path once, send the receipt, book it. */
async function finishCaptured(
  chargeRowId: string,
  opts: { trigger: ChargeTrigger; actor?: { userId?: string | null; userEmail?: string | null } | null },
): Promise<ChargeOutcome> {
  const ch = await prisma.membershipCharge.findUniqueOrThrow({ where: { id: chargeRowId } })
  const before = await prisma.order.findUnique({ where: { id: ch.orderId }, select: { paymentStatus: true, paymentId: true } })
  const paymentId = `qbo_${ch.chargeId}`
  if (before?.paymentStatus === 'UNPAID' || before?.paymentStatus === 'FAILED') {
    await prisma.order.update({ where: { id: ch.orderId }, data: { paymentMethod: 'card' } })
  }
  const confirmed = await confirmOrderPayment(ch.orderId, {
    actor: opts.actor ?? null,
    paymentId,
    source: `quickbooks card (${opts.trigger})`,
    // The card receipt below replaces the Zelle "payment received" email.
    customerEmail: false,
  })
  if (!confirmed.ok) {
    console.error(`[membership-card] charge ${ch.chargeId} captured but invoice not confirmed: ${confirmed.error}`)
    await prisma.membershipCharge.update({ where: { id: ch.id }, data: { message: `captured; invoice not confirmed: ${confirmed.error}`.slice(0, 1000) } })
    return { ok: false, reason: 'error', why: 'Your card was charged but we could not finish activating. We have been alerted.', status: 500 }
  }
  if (confirmed.alreadyPaid && before?.paymentId && before.paymentId !== paymentId) {
    // Paid another way (an admin marked a Zelle deposit) while this charge ran.
    await prisma.membershipCharge.update({
      where: { id: ch.id },
      data: { message: 'Invoice was already paid another way — refund this charge from the order page.' },
    })
    console.error(`[membership-card] charge ${ch.chargeId} on an invoice already paid (${before.paymentId})`)
  }
  const m = await prisma.membership.update({
    where: { id: ch.membershipId },
    data: { paymentProvider: CARD_PROVIDER, cardFailures: 0, lastCardError: null, nextCardAttemptAt: null },
    include: { user: { select: { name: true } } },
  })

  const order = await prisma.order.findUniqueOrThrow({ where: { id: ch.orderId }, select: { orderNumber: true, email: true, notes: true } })
  const tierNames = await getTierLabels()
  const planLabel = tierPlanName(order.notes?.split(':')[2] ?? m.tier, tierNames)
  void notifyEmail({
    key: 'membership.card_charged',
    dedupeKey: ch.id,
    to: order.email,
    userId: m.userId,
    content: () =>
      membershipCardCharged({
        name: m.user.name?.split(' ')[0] ?? 'there',
        planLabel,
        amountCents: ch.amountCents,
        cardLabel: cardLabel(m),
        invoiceNumber: order.orderNumber,
        renewsAt: m.renewsAt,
      }),
  })
  // Into the books. Never blocks: a failure stays on the row for the cron.
  await bookCharge(ch.id).catch((err) => console.error('[membership-card] booking failed:', err))
  return { ok: true, chargeId: ch.chargeId, orderId: ch.orderId }
}

/* ── the open invoice ─────────────────────────────────────────────────── */

/** The membership's open (unpaid, not cancelled) invoice for its own row, if any. */
export async function openInvoice(m: { id: string; pendingInvoiceOrderId: string | null }) {
  if (!m.pendingInvoiceOrderId) return null
  const o = await prisma.order.findUnique({
    where: { id: m.pendingInvoiceOrderId },
    select: { id: true, orderNumber: true, total: true, paymentStatus: true, status: true, notes: true },
  })
  if (!o || o.status === 'CANCELLED' || (o.paymentStatus !== 'UNPAID' && o.paymentStatus !== 'FAILED')) return null
  if (!o.notes?.startsWith(`${MEMBERSHIP_NOTE_PREFIX}${m.id}:`)) return null
  return o
}

/* ── the renewal run ──────────────────────────────────────────────────── */

export type RenewalRun = {
  inert: boolean
  examined: number
  charged: number
  declined: number
  unknown: number
  skipped: number
  booked: number
  results: Array<{ membershipId: string; outcome: string; detail?: string }>
}

/** The daily card renewal run (cron/membership-card-renewals). */
export async function renewDueCardMemberships(now = new Date(), limit = 200): Promise<RenewalRun> {
  const out: RenewalRun = { inert: false, examined: 0, charged: 0, declined: 0, unknown: 0, skipped: 0, booked: 0, results: [] }
  if (!(await billingLive())) return { ...out, inert: true }
  // Keeps the connection alive: each run refreshes an expired access token,
  // which rotates the refresh token long before its 100 days are up.
  const tok = await accessToken()
  if (!tok.ok) {
    out.results.push({ membershipId: '-', outcome: 'error', detail: tok.why })
    return out
  }

  const due = await prisma.membership.findMany({
    where: {
      paymentProvider: CARD_PROVIDER,
      cardId: { not: null },
      status: 'ACTIVE',
      tier: { not: 'NONE' },
      renewsAt: { lte: now },
      cardFailures: { lt: MAX_AUTO_ATTEMPTS },
      OR: [{ nextCardAttemptAt: null }, { nextCardAttemptAt: { lte: now } }],
    },
    include: { user: { select: { email: true } } },
    orderBy: { renewsAt: 'asc' },
    take: limit,
  })
  // Lost answers from earlier runs are replayed even when not otherwise due.
  const unknownRows = await prisma.membershipCharge.findMany({
    where: { status: 'unknown' },
    select: { membershipId: true },
    distinct: ['membershipId'],
    take: limit,
  })
  const ids = new Set(due.map((m) => m.id))
  const extra = unknownRows.filter((u) => !ids.has(u.membershipId)).map((u) => u.membershipId)
  const extraRows = extra.length
    ? await prisma.membership.findMany({ where: { id: { in: extra } }, include: { user: { select: { email: true } } } })
    : []
  const all = [...due, ...extraRows]
  out.examined = all.length

  const tierNames = await getTierLabels()
  for (const m of all) {
    try {
      const outcome = await withCardLease(m.id, async () => {
        let inv = await openInvoice(m)
        if (!inv) {
          if (!due.some((d) => d.id === m.id)) return { label: 'skipped', detail: 'nothing open' }
          const amountCents = m.monthlyPriceCents
          if (amountCents <= 0 || !m.user.email) return { label: 'skipped', detail: 'zero amount or no email' }
          const order = await createMembershipInvoice({
            membershipId: m.id,
            userId: m.userId,
            email: m.user.email,
            tier: m.tier as PaidTierKey,
            planName: tierPlanName(m.tier, tierNames),
            amountCents,
            paymentMethod: 'card',
          })
          inv = { ...order }
        }
        const r = await chargeMembershipInvoice(inv.id, { trigger: 'renewal' })
        if (r.ok) return { label: 'charged' }
        return { label: r.reason === 'declined' ? 'declined' : r.reason === 'unknown' ? 'unknown' : 'skipped', detail: r.why }
      })
      if (outcome.label === 'charged') out.charged += 1
      else if (outcome.label === 'declined') out.declined += 1
      else if (outcome.label === 'unknown') out.unknown += 1
      else out.skipped += 1
      out.results.push({ membershipId: m.id, outcome: outcome.label, detail: outcome.detail })
    } catch (err) {
      out.skipped += 1
      out.results.push({
        membershipId: m.id,
        outcome: err instanceof CardBusyError ? 'busy' : 'error',
        detail: err instanceof Error ? err.message.slice(0, 200) : String(err),
      })
    }
  }

  // Charges captured but not yet in the books (QuickBooks was down, etc.).
  const unbooked = await prisma.membershipCharge.findMany({
    where: { status: { in: ['captured', 'refunded'] }, salesReceiptId: null },
    select: { id: true },
    take: 50,
  })
  for (const u of unbooked) {
    const b = await bookCharge(u.id).catch(() => ({ ok: false as const }))
    if (b.ok) out.booked += 1
  }
  return out
}

/* ── admin: retry and refund ──────────────────────────────────────────── */

/** Admin "Retry" on a failed card renewal: one new attempt on the open invoice, audit-logged. */
export async function adminRetryCharge(membershipId: string, actor: { userId: string; userEmail: string | null }): Promise<ChargeOutcome> {
  const m = await prisma.membership.findUnique({ where: { id: membershipId } })
  if (!m) return { ok: false, reason: 'not_payable', why: 'Membership not found', status: 404 }
  if (!(await billingLive())) return { ok: false, reason: 'error', why: 'QuickBooks is not connected.', status: 409 }
  const inv = await openInvoice(m)
  if (!inv) return { ok: false, reason: 'not_payable', why: 'This membership has no open invoice to charge.', status: 409 }
  const r = await withCardLease(m.id, () => chargeMembershipInvoice(inv.id, { trigger: 'admin_retry', actor }))
  await logAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: 'membership.card_retry',
    entityType: 'Membership',
    entityId: m.id,
    metadata: { orderId: inv.id, orderNumber: inv.orderNumber, amount: inv.total, outcome: r.ok ? 'captured' : r.reason },
  })
  return r
}

/** Is this order paid by a QuickBooks Payments membership charge? (paymentId qbo_<chargeId>) */
export const isQboChargePayment = (paymentId: string | null | undefined) => !!paymentId && paymentId.startsWith('qbo_')

/**
 * Refund (part of) a membership card charge through QuickBooks Payments. Used
 * by the admin order refund route for "Original payment". `refundKey` (the
 * Refund row id) is the Request-Id, so a retried request never refunds twice.
 */
export async function refundCardCharge(input: {
  orderId: string
  paymentId: string
  amountCents: number
  refundKey: string
}): Promise<{ success: true; refundId: string } | { success: false; error: string }> {
  const chargeId = input.paymentId.replace(/^qbo_/, '')
  const ch = await prisma.membershipCharge.findFirst({ where: { orderId: input.orderId, chargeId, status: { in: ['captured', 'refunded'] } } })
  if (!ch) return { success: false, error: 'No QuickBooks charge found for this order.' }
  if (input.amountCents > ch.amountCents - ch.refundedCents) {
    return { success: false, error: `Only $${((ch.amountCents - ch.refundedCents) / 100).toFixed(2)} of this card charge is left to refund.` }
  }
  const r = await paymentsCall<{ id?: string; status?: string }>(
    'POST',
    `/quickbooks/v4/payments/charges/${encodeURIComponent(chargeId)}/refunds`,
    { amount: paymentsAmount(input.amountCents), description: 'Membership refund', context: { isEcommerce: true, mobile: false } },
    requestId('vprefund', input.refundKey),
  )
  if (!r.ok || !r.body.id || (r.body.status && !['ISSUED', 'SUCCEEDED', 'CAPTURED'].includes(r.body.status))) {
    const why = r.ok ? `QuickBooks Payments answered ${r.body.status ?? 'without a refund'}` : r.why
    return { success: false, error: why }
  }
  const refunded = ch.refundedCents + input.amountCents
  await prisma.membershipCharge.update({
    where: { id: ch.id },
    data: { refundedCents: refunded, status: refunded >= ch.amountCents ? 'refunded' : 'captured' },
  })
  const seq = await prisma.refund.count({ where: { orderId: input.orderId, status: 'PROCESSED' } })
  const booked = await bookRefund({ chargeRowId: ch.id, refundId: r.body.id, amountCents: input.amountCents, seq: seq + 1 }).catch(
    (err) => ({ ok: false as const, why: String(err) }),
  )
  if (!booked.ok) {
    await prisma.membershipCharge.update({ where: { id: ch.id }, data: { bookError: `refund not booked: ${booked.why}`.slice(0, 1000) } })
  }
  return { success: true, refundId: `qbo_refund_${r.body.id}` }
}
