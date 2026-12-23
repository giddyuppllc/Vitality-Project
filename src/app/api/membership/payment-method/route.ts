import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notifyEmail } from '@/lib/notify'
import { membershipInvoice } from '@/lib/email-templates'
import { getZelleIdentity } from '@/lib/zelle'
import { getTierLabels } from '@/lib/tier-benefits'
import { tierPlanName } from '@/lib/membership-tiers'
import { billingLive } from '@/lib/quickbooks/connection'
import { checkRateLimit } from '@/lib/rate-limit'
import {
  CARD_PROVIDER,
  CardBusyError,
  chargeMembershipInvoice,
  openInvoice,
  saveCardFromToken,
  withCardLease,
} from '@/lib/membership-card'

/**
 * POST — the member's own payment method, from /account/membership.
 *
 *   { method: 'card', cardToken? }  pay by card from now on. A new card comes
 *       as Intuit's one-time token (the number never reaches us); without one
 *       the card already on file is used. An invoice that is already due
 *       (first payment, overdue or paused) is charged straight away; a renewal
 *       not yet due is charged on its date by the renewal cron.
 *   { method: 'zelle' }  pay by Zelle from now on. The card stays on file so
 *       switching back is one tap. An open invoice gets its Zelle instructions.
 */
const schema = z.object({
  method: z.enum(['card', 'zelle']),
  cardToken: z.string().min(1).max(200).optional(),
})

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Sign in' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'Choose card or Zelle' }, { status: 400 })
  const { method, cardToken } = parsed.data

  const m = await prisma.membership.findUnique({ where: { userId: session.user.id } })
  if (!m || m.tier === 'NONE' || m.status === 'CANCELLED') {
    return NextResponse.json({ error: 'There is no membership to change on this account.' }, { status: 404 })
  }

  if (method === 'zelle') {
    await prisma.membership.update({
      where: { id: m.id },
      data: { paymentProvider: 'zelle', nextCardAttemptAt: null },
    })
    const inv = await openInvoice(m)
    if (inv) {
      const tierNames = await getTierLabels()
      const planLabel = tierPlanName(inv.notes?.split(':')[2] ?? m.tier, tierNames)
      const zelle = await getZelleIdentity()
      const html = membershipInvoice({
        name: session.user.name ?? null,
        planLabel,
        amountCents: inv.total,
        invoiceNumber: inv.orderNumber,
        zelle,
        tierNames,
      })
      const amount = `$${(inv.total / 100).toFixed(2)}`
      // Same keys the Zelle flows use, so nobody gets the same invoice twice.
      void notifyEmail(
        m.status === 'PENDING_PAYMENT'
          ? {
              key: 'membership.invoice',
              dedupeKey: inv.id,
              to: session.user.email,
              userId: session.user.id,
              content: { subject: `Activate your ${planLabel} membership — Zelle ${amount}`, html },
            }
          : {
              key: 'membership.renewal_invoice',
              dedupeKey: `${m.id}:${inv.orderNumber}`,
              to: session.user.email,
              userId: session.user.id,
              content: { subject: `${planLabel} renewal — ${amount} via Zelle (memo ${inv.orderNumber})`, html },
            },
      )
    }
    return NextResponse.json({
      ok: true,
      method: 'zelle',
      openInvoice: inv ? { orderNumber: inv.orderNumber, total: inv.total } : null,
    })
  }

  // card
  if (!(await billingLive())) {
    return NextResponse.json({ error: 'Card payment is not available right now.' }, { status: 409 })
  }
  const limited = checkRateLimit(req, 'membership-card', { limit: 6, windowMs: 10 * 60_000 })
  if (!limited.allowed) {
    return NextResponse.json({ error: 'Too many card attempts. Try again in a few minutes.' }, { status: 429 })
  }
  try {
    const out = await withCardLease(m.id, async () => {
      if (cardToken) {
        const saved = await saveCardFromToken(m.id, cardToken)
        if (!saved.ok) return { status: saved.status, body: { error: saved.why } as Record<string, unknown> }
      } else {
        const fresh = await prisma.membership.findUnique({ where: { id: m.id }, select: { cardId: true } })
        if (!fresh?.cardId) return { status: 400, body: { error: 'Enter your card details.' } as Record<string, unknown> }
      }
      await prisma.membership.update({ where: { id: m.id }, data: { paymentProvider: CARD_PROVIDER } })
      const current = await prisma.membership.findUniqueOrThrow({ where: { id: m.id } })
      const card = { brand: current.cardBrand, last4: current.cardLast4 }
      const inv = await openInvoice(current)
      const due = !!inv && (current.status !== 'ACTIVE' || !current.renewsAt || current.renewsAt.getTime() <= Date.now())
      if (!inv || !due) {
        return { status: 200, body: { ok: true, method: 'card', charged: false, card } as Record<string, unknown> }
      }
      const r = await chargeMembershipInvoice(inv.id, { trigger: 'card_update' })
      if (!r.ok) {
        // The card is saved and chosen; only the charge failed.
        return { status: r.status, body: { error: r.why, cardSaved: true } as Record<string, unknown> }
      }
      return {
        status: 200,
        body: { ok: true, method: 'card', charged: true, orderNumber: inv.orderNumber, card } as Record<string, unknown>,
      }
    })
    return NextResponse.json(out.body, { status: out.status })
  } catch (err) {
    if (err instanceof CardBusyError) return NextResponse.json({ error: err.message }, { status: 409 })
    console.error('[membership/payment-method]', err)
    return NextResponse.json({ error: 'Could not update your payment method' }, { status: 500 })
  }
}
