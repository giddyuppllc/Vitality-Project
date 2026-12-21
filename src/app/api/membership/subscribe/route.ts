import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { notifyEmail } from '@/lib/notify'
import { membershipInvoice } from '@/lib/email-templates'
import { getZelleIdentity } from '@/lib/zelle'
import { generateOrderNumber } from '@/lib/utils'
import { setProductStatus } from '@/lib/products'
import { z } from 'zod'
import { recordReferral } from '@/lib/vip/referrals'
import { getTierBenefit, getTierLabels } from '@/lib/tier-benefits'
import { TIER_BENEFITS, tierPlanName } from '@/lib/membership-tiers'

// Customer signs up for a membership tier. We create the Membership row in
// PENDING_PAYMENT status, an unpaid Zelle invoice Order tagged as a
// membership invoice via Order.notes, and email Zelle instructions. Admin
// flips Order to PAID via mark-paid, which activates the Membership.
const subscribeSchema = z.object({
  tier: z.enum(['CLUB', 'PLUS', 'PREMIUM']),
  // Clubhouse referral: the referring member's number (lib/vip/referrals.ts).
  ref: z.string().max(40).optional(),
})

const TIER_SKUS: Record<'CLUB' | 'PLUS' | 'PREMIUM', string> = {
  CLUB: 'VP-MEM-CLUB',
  PLUS: 'VP-MEM-PLUS',
  PREMIUM: 'VP-MEM-PREMIUM',
}

const MEMBERSHIP_PRODUCT_SLUG = 'vitality-membership'

// Ensure the hidden Membership product + the tier's variant exist.
// Idempotent — safe to call on every subscribe.
//
// Defense in depth: on 2026-05-18 this product was found at status=ACTIVE,
// leaking onto the public /products listing as a $25 card. Root cause was
// never identified (AuditLog had zero rows). To guarantee it can never
// reappear on the storefront, every subscribe call now re-archives the
// product if it's somehow ACTIVE — via setProductStatus so the correction
// is itself audit-logged.
async function ensureMembershipVariant(tier: 'CLUB' | 'PLUS' | 'PREMIUM', planName: string) {
  const benefits = await getTierBenefit(tier)
  const product = await prisma.product.upsert({
    where: { slug: MEMBERSHIP_PRODUCT_SLUG },
    update: {},
    create: {
      slug: MEMBERSHIP_PRODUCT_SLUG,
      name: 'Vitality Membership',
      shortDesc: 'Monthly membership — billed via Zelle',
      description:
        'Membership billing line item. Not for direct purchase — placed via the /membership flow.',
      price: 2500,
      status: 'ARCHIVED',
      trackInventory: false,
      sku: 'VP-MEM',
    },
  })
  // Re-archive if it ever drifts to ACTIVE.
  if (product.status === 'ACTIVE') {
    await setProductStatus(product.id, 'ARCHIVED', {
      source: 'membership/subscribe (auto-correct)',
    })
  }
  // Found by SKU (stable), not by name: the tier's name is admin-editable,
  // so a rename updates the variant's name instead of making a second one.
  // Rows made before this change are matched by their old built-in name.
  const existingVariant =
    (await prisma.productVariant.findFirst({ where: { productId: product.id, sku: TIER_SKUS[tier] } })) ??
    (await prisma.productVariant.findFirst({ where: { productId: product.id, name: TIER_BENEFITS[tier].planName } }))
  const variant = existingVariant
    ? await prisma.productVariant.update({
        where: { id: existingVariant.id },
        data: { price: benefits.monthlyPriceCents, name: planName },
      })
    : await prisma.productVariant.create({
        data: {
          productId: product.id,
          name: planName,
          sku: TIER_SKUS[tier],
          price: benefits.monthlyPriceCents,
          inventory: 0,
        },
      })
  return { product, variant }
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
    const { tier, ref } = subscribeSchema.parse(body)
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
    // Already holding an open invoice for this tier? (A first signup, or an
    // active member's pending tier change.)
    if (existing?.pendingInvoiceOrderId) {
      const openInvoice = await prisma.order.findUnique({
        where: { id: existing.pendingInvoiceOrderId },
        select: { id: true, orderNumber: true, paymentStatus: true, status: true, total: true, notes: true },
      })
      if (
        openInvoice &&
        openInvoice.paymentStatus === 'UNPAID' &&
        openInvoice.status !== 'CANCELLED' &&
        openInvoice.notes === `MEMBERSHIP:${existing.id}:${tier}`
      ) {
        return NextResponse.json({
          ok: true,
          alreadyPending: true,
          orderNumber: openInvoice.orderNumber,
          total: openInvoice.total,
        })
      }
    }

    const benefits = await getTierBenefit(tier)
    // Plan name on the invoice and emails: the tier's live (admin-editable) name.
    const tierNames = await getTierLabels()
    const planName = tierPlanName(tier, tierNames)
    // A tier the admin closed to signups (/admin/membership) can't be joined.
    if (!benefits.active) {
      return NextResponse.json({ error: `${benefits.label} is not open to new members right now.` }, { status: 409 })
    }
    const { product, variant } = await ensureMembershipVariant(tier, planName)

    // An ACTIVE member changing tier keeps the tier they have paid for until
    // the new invoice is paid — mark-paid switches the tier then. (Previously
    // the row was flipped to PENDING_PAYMENT on the new tier at once, so a
    // paying Plus member lost every benefit the moment they clicked
    // "upgrade", and stayed that way if they never paid the difference.)
    // Everyone else gets the row in PENDING_PAYMENT on the requested tier.
    const keepActive = !!existing && existing.status === 'ACTIVE' && existing.tier !== 'NONE'
    const membership = keepActive
      ? existing
      : await prisma.membership.upsert({
          where: { userId: session.user.id },
          update: {
            tier,
            status: 'PENDING_PAYMENT',
            monthlyPriceCents: benefits.monthlyPriceCents,
            paymentProvider: 'zelle',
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

    // Create the first Zelle invoice Order. Tag it via notes so mark-paid
    // can route it to membership activation.
    const orderNumber = generateOrderNumber()
    const lineName = `${planName} — Monthly Membership`
    const order = await prisma.order.create({
      data: {
        orderNumber,
        userId: session.user.id,
        email: session.user.email!,
        subtotal: benefits.monthlyPriceCents,
        total: benefits.monthlyPriceCents,
        paymentMethod: 'zelle',
        paymentStatus: 'UNPAID',
        status: 'PENDING',
        notes: `MEMBERSHIP:${membership.id}:${tier}`,
        items: {
          create: [
            {
              productId: product.id,
              variantId: variant.id,
              name: lineName,
              sku: variant.sku,
              price: benefits.monthlyPriceCents,
              quantity: 1,
              total: benefits.monthlyPriceCents,
            },
          ],
        },
      },
    })

    await prisma.membership.update({
      where: { id: membership.id },
      data: { pendingInvoiceOrderId: order.id },
    })

    // Email Zelle instructions via the dedicated membership template. The
    // Order.notes "MEMBERSHIP:..." marker is what mark-paid uses to flip
    // the Membership to ACTIVE once Edward confirms the Zelle deposit.
    const zelle = await getZelleIdentity()
    void (async () => {
      try {
        const html = membershipInvoice({
          name: session.user.name ?? null,
          planLabel: planName,
          amountCents: benefits.monthlyPriceCents,
          invoiceNumber: order.orderNumber,
          zelle,
          tierNames,
        })
        const amount = `$${(benefits.monthlyPriceCents / 100).toFixed(2)}`
        const text = `Hi ${session.user.name?.split(' ')[0] ?? 'there'},

Thanks for joining The Vitality Project. To activate your ${planName} membership, send ${amount} via Zelle to ${zelle.primary}${zelle.altHandle ? ` (or ${zelle.altHandle})` : ''}.

Memo: ${order.orderNumber}
Amount: ${amount}

Membership turns on the moment funds arrive — usually same day.

— The Vitality Project`
        await notifyEmail({
          key: 'membership.invoice',
          dedupeKey: order.id,
          to: session.user.email,
          userId: session.user.id,
          content: { subject: `Activate your ${planName} membership — Zelle ${amount}`, html, text },
        })
      } catch (err) {
        console.error('[membership/subscribe] email send failed:', err)
      }
    })()

    return NextResponse.json({
      ok: true,
      membershipId: membership.id,
      orderNumber: order.orderNumber,
      total: order.total,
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
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Subscribe failed' },
      { status: 500 },
    )
  }
}
