import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notifyEmail } from '@/lib/notify'
import { membershipInvoice } from '@/lib/email-templates'
import { getZelleIdentity } from '@/lib/zelle'
import { z } from 'zod'
import { recordReferral } from '@/lib/vip/referrals'
import { getTierBenefit, getTierLabels } from '@/lib/tier-benefits'
import { tierPlanName } from '@/lib/membership-tiers'
import { createMembershipInvoice, membershipNote } from '@/lib/membership-invoice'
import { billingLive } from '@/lib/quickbooks/connection'
import { CardBusyError, chargeMembershipInvoice, saveCardFromToken, withCardLease } from '@/lib/membership-card'
import { checkRateLimit } from '@/lib/rate-limit'

// Customer signs up for a membership tier. We create the Membership row in
// PENDING_PAYMENT status and an unpaid invoice Order tagged as a membership
// invoice via Order.notes. Then either:
//   zelle  email Zelle instructions; admin mark-paid activates it (unchanged)
//   card   (only when QuickBooks Payments is connected) save the card from
//          Intuit's one-time token and charge the invoice now; a captured
//          charge runs the same paid-cycle path mark-paid does
//          (lib/membership-card.ts → confirmOrderPayment).
const subscribeSchema = z.object({
  tier: z.enum(['CLUB', 'PLUS', 'PREMIUM']),
  // Clubhouse referral: the referring member's number (lib/vip/referrals.ts).
  ref: z.string().max(40).optional(),
  paymentMethod: z.enum(['zelle', 'card']).default('zelle'),
  // Intuit's one-time card token (the card number never comes here).
  cardToken: z.string().min(1).max(200).optional(),
})

/** Email the Zelle instructions for one invoice (once per invoice: keyed on the order). */
function sendZelleInvoice(args: {
  user: { id: string; name?: string | null; email?: string | null }
  planName: string
  amountCents: number
  orderId: string
  orderNumber: string
  tierNames: Awaited<ReturnType<typeof getTierLabels>>
}) {
  void (async () => {
    try {
      const zelle = await getZelleIdentity()
      const html = membershipInvoice({
        name: args.user.name ?? null,
        planLabel: args.planName,
        amountCents: args.amountCents,
        invoiceNumber: args.orderNumber,
        zelle,
        tierNames: args.tierNames,
      })
      const amount = `$${(args.amountCents / 100).toFixed(2)}`
      const text = `Hi ${args.user.name?.split(' ')[0] ?? 'there'},

Thanks for joining The Vitality Project. To activate your ${args.planName} membership, send ${amount} via Zelle to ${zelle.primary}${zelle.altHandle ? ` (or ${zelle.altHandle})` : ''}.

Memo: ${args.orderNumber}
Amount: ${amount}

Membership turns on the moment funds arrive — usually same day.

— The Vitality Project`
      await notifyEmail({
        key: 'membership.invoice',
        dedupeKey: args.orderId,
        to: args.user.email,
        userId: args.user.id,
        content: { subject: `Activate your ${args.planName} membership — Zelle ${amount}`, html, text },
      })
    } catch (err) {
      console.error('[membership/subscribe] email send failed:', err)
    }
  })()
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Sign in to subscribe' },
        { status: 401 },
      )
    }
    const body = await req.json().catch(() => ({}))
    const { tier, ref, paymentMethod, cardToken } = subscribeSchema.parse(body)
    const byCard = paymentMethod === 'card'
    if (byCard) {
      // Card payment exists only while QuickBooks is configured and connected.
      if (!(await billingLive())) {
        return NextResponse.json({ error: 'Card payment is not available. Choose Zelle.' }, { status: 409 })
      }
      const limited = checkRateLimit(req, 'membership-card', { limit: 6, windowMs: 10 * 60_000 })
      if (!limited.allowed) {
        return NextResponse.json({ error: 'Too many card attempts. Try again in a few minutes.' }, { status: 429 })
      }
    }
    // Member-gets-member: remember who referred this person (best-effort,
    // never blocks signup; the award is paid when the first invoice is paid).
    if (ref) await recordReferral(session.user.id, ref)

    // Already ACTIVE on this tier? Idempotent return.
    const existing = await prisma.membership.findUnique({
      where: { userId: session.user.id },
    })
    if (existing && existing.tier === tier && existing.status === 'ACTIVE') {
      return NextResponse.json({
        ok: true,
        alreadyActive: true,
        membership: existing,
      })
    }
    const tierNames = await getTierLabels()
    const planName = tierPlanName(tier, tierNames)

    // Already holding an open invoice for this tier? (A first signup, or an
    // active member's pending tier change.) Zelle: point at it (and make sure
    // its instructions were emailed — an invoice first tried by card had none).
    // Card: charge that same invoice rather than raising a second one.
    let invoice: { id: string; orderNumber: string; total: number } | null = null
    let membershipId = existing?.id ?? null
    if (existing?.pendingInvoiceOrderId) {
      const openInvoice = await prisma.order.findUnique({
        where: { id: existing.pendingInvoiceOrderId },
        select: { id: true, orderNumber: true, paymentStatus: true, status: true, total: true, notes: true },
      })
      if (
        openInvoice &&
        openInvoice.paymentStatus === 'UNPAID' &&
        openInvoice.status !== 'CANCELLED' &&
        openInvoice.notes === membershipNote(existing.id, tier)
      ) {
        if (!byCard) {
          sendZelleInvoice({
            user: session.user,
            planName,
            amountCents: openInvoice.total,
            orderId: openInvoice.id,
            orderNumber: openInvoice.orderNumber,
            tierNames,
          })
          return NextResponse.json({
            ok: true,
            alreadyPending: true,
            orderNumber: openInvoice.orderNumber,
            total: openInvoice.total,
          })
        }
        invoice = openInvoice
      }
    }

    if (!invoice) {
      const benefits = await getTierBenefit(tier)
      // A tier the admin closed to signups (/admin/membership) can't be joined.
      if (!benefits.active) {
        return NextResponse.json({ error: `${benefits.label} is not open to new members right now.` }, { status: 409 })
      }

      // An ACTIVE member changing tier keeps the tier they have paid for until
      // the new invoice is paid — mark-paid switches the tier then. (Previously
      // the row was flipped to PENDING_PAYMENT on the new tier at once, so a
      // paying Plus member lost every benefit the moment they clicked
      // "upgrade", and stayed that way if they never paid the difference.)
      // Everyone else gets the row in PENDING_PAYMENT on the requested tier.
      // The provider turns to 'quickbooks' only once a card charge captures
      // (lib/membership-card.ts); until then the invoice is payable by Zelle.
      const keepActive = !!existing && existing.status === 'ACTIVE' && existing.tier !== 'NONE'
      const membership = keepActive
        ? existing
        : await prisma.membership.upsert({
            where: { userId: session.user.id },
            update: {
              tier,
              status: 'PENDING_PAYMENT',
              monthlyPriceCents: benefits.monthlyPriceCents,
              ...(byCard ? {} : { paymentProvider: 'zelle' }),
              cancelledAt: null,
            },
            create: {
              userId: session.user.id,
              tier,
              status: 'PENDING_PAYMENT',
              monthlyPriceCents: benefits.monthlyPriceCents,
              paymentProvider: 'zelle',
            },
          })
      membershipId = membership.id

      // The invoice this one replaces (another tier) is closed, so only one
      // membership invoice is ever open and the lifecycle crons chase the right
      // one. Its MEMBERSHIP: note is untouched: if the customer had already sent
      // that Zelle, mark-paid still activates exactly the tier it was for.
      if (existing?.pendingInvoiceOrderId) {
        await prisma.order.updateMany({
          where: { id: existing.pendingInvoiceOrderId, paymentStatus: 'UNPAID', status: 'PENDING' },
          data: { status: 'CANCELLED' },
        })
      }

      // The invoice Order, tagged via notes so a payment (mark-paid or a card
      // charge) routes to membership activation.
      invoice = await createMembershipInvoice({
        membershipId: membership.id,
        userId: session.user.id,
        email: session.user.email!,
        tier,
        planName,
        amountCents: benefits.monthlyPriceCents,
        paymentMethod: byCard ? 'card' : 'zelle',
      })

      if (!byCard) {
        // Email Zelle instructions via the dedicated membership template. The
        // Order.notes "MEMBERSHIP:..." marker is what mark-paid uses to flip
        // the Membership to ACTIVE once Edward confirms the Zelle deposit.
        sendZelleInvoice({
          user: session.user,
          planName,
          amountCents: invoice.total,
          orderId: invoice.id,
          orderNumber: invoice.orderNumber,
          tierNames,
        })
        return NextResponse.json({
          ok: true,
          membershipId: membership.id,
          orderNumber: invoice.orderNumber,
          total: invoice.total,
          tier,
        })
      }
    }

    // Card: save the card (when a new one was entered) and charge the invoice.
    const inv = invoice
    const mid = membershipId!
    const result = await withCardLease(mid, async () => {
      if (cardToken) {
        const saved = await saveCardFromToken(mid, cardToken)
        if (!saved.ok) return { ok: false as const, why: saved.why, status: saved.status }
      } else {
        const m = await prisma.membership.findUnique({ where: { id: mid }, select: { cardId: true } })
        if (!m?.cardId) return { ok: false as const, why: 'Enter your card details.', status: 400 }
      }
      const r = await chargeMembershipInvoice(inv.id, { trigger: 'signup' })
      return r.ok ? { ok: true as const } : { ok: false as const, why: r.why, status: r.status }
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.why, orderNumber: inv.orderNumber }, { status: result.status })
    }
    return NextResponse.json({
      ok: true,
      paid: true,
      paymentMethod: 'card',
      membershipId: mid,
      orderNumber: inv.orderNumber,
      total: inv.total,
      tier,
    })
  } catch (error) {
    console.error('[membership/subscribe] error:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0].message },
        { status: 400 },
      )
    }
    if (error instanceof CardBusyError) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Subscribe failed' },
      { status: 500 },
    )
  }
}
