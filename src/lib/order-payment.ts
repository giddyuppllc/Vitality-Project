/**
 * The paid-order pipeline: an order's UNPAID -> PAID transition and everything
 * that follows it (membership activation / training grant, or fulfilment
 * routing + stock + loyalty points + affiliate commission, then the
 * "payment received" email and the admin "ready to ship" alert).
 *
 * One pipeline for every way an order becomes paid: an admin confirming a
 * Zelle deposit (/api/admin/orders/[id]/mark-paid) and a $0 order fully
 * covered by member credits (/api/checkout-zelle), which is paid the moment
 * it is placed. Exactly once per order: the transition is claimed with one
 * conditional update.
 */
import { prisma } from '@/lib/prisma'
import { commissionEarned, membershipActivated, membershipCycleCredits, membershipTierChanged, zellePaymentConfirmed } from '@/lib/email-templates'
import { getTierBenefits, getTierLabels } from '@/lib/tier-benefits'
import { routeOrderToFacilities } from '@/lib/fulfillment'
import { awardPointsForOrder } from '@/lib/loyalty'
import { notifyAdmin, notifyEmail } from '@/lib/notify'
import { decrementStock } from '@/lib/inventory'
import { outstandingOrderCredit } from '@/lib/order-credit'
import { sendClubhouseWelcome } from '@/lib/vip/mailer'
import { awardReferralOnFirstPayment } from '@/lib/vip/referrals'
import { awardCustomerReferral } from '@/lib/customer-referral'
import { grantTrainingFromOrder, isTrainingInvoice } from '@/lib/vip/training-invoice'
import { logAudit } from '@/lib/audit'
import { getSiteConfig } from '@/lib/site-settings'
import { tierPlanName } from '@/lib/membership-tiers'

export const MEMBERSHIP_NOTE_PREFIX = 'MEMBERSHIP:'

// If this order is a membership invoice (notes starts with "MEMBERSHIP:<id>:<tier>"),
// flip the Membership to ACTIVE, stamp paymentConfirmedAt, push renewsAt 30d
// forward, and email the customer that they're activated.
async function activateMembershipFromOrder(order: {
  id: string
  notes: string | null
  email: string
  subtotal: number
  user: { name: string | null } | null
}) {
  if (!order.notes?.startsWith(MEMBERSHIP_NOTE_PREFIX)) return
  const [, membershipId, tier] = order.notes.split(':')
  if (!membershipId) return

  const membership = await prisma.membership.findUnique({
    where: { id: membershipId },
  })
  if (!membership) return

  const now = new Date()
  // Rolling 30-day cycle. If renewsAt is in the future (renewal flow), push
  // from there; otherwise start a fresh cycle from now.
  const baseDate =
    membership.renewsAt && membership.renewsAt > now ? membership.renewsAt : now
  const renewsAt = new Date(baseDate.getTime() + 30 * 86400e3)

  const isFirstActivation = !membership.paymentConfirmedAt
  const tierKey =
    tier === 'CLUB' || tier === 'PLUS' || tier === 'PREMIUM' ? tier : null
  const benefits = (await getTierBenefits())[tierKey ?? 'NONE']

  await prisma.membership.update({
    where: { id: membershipId },
    data: {
      // The tier is the one THIS invoice was for. It was left as whatever the
      // row said, so with two open invoices (signed up for Club, then clicked
      // Premium) paying the $25 Club invoice activated Premium Stacks.
      ...(tierKey && tierKey !== membership.tier
        ? { tier: tierKey, monthlyPriceCents: order.subtotal }
        : {}),
      status: 'ACTIVE',
      paymentConfirmedAt: membership.paymentConfirmedAt ?? now,
      renewsAt,
      pendingInvoiceOrderId:
        membership.pendingInvoiceOrderId === order.id
          ? null
          : membership.pendingInvoiceOrderId,
      // Grant this cycle's allotment. Use-it-or-lose-it: each paid cycle
      // overwrites the prior balance (peptides reuse the existing counters;
      // supplies are a single per-cycle flag).
      freePeptideCreditsThisPeriod: benefits.freePeptideCreditsPerPeriod,
      freePeptidesUsedThisPeriod: 0,
      freeSuppliesClaimedThisPeriod: false,
    },
  })

  // First activation opens the members' clubhouse (vitalityproject.vip):
  // send its welcome email once — the hand-off back to .vip after joining.
  if (isFirstActivation) {
    void sendClubhouseWelcome(membership.userId).catch((err) =>
      console.error('[mark-paid] clubhouse welcome failed:', err),
    )
    // Clubhouse referral points for whoever referred this member (exactly
    // once per referred person; no-op when nobody did).
    await awardReferralOnFirstPayment(membership.userId).catch((err) =>
      console.error('[mark-paid] referral award failed:', err),
    )
  }

  const tierNames = await getTierLabels()
  const planLabel = tierPlanName(tier, tierNames)
  const name = order.user?.name ?? 'there'
  // A paying member moved to a different plan (an upgrade/downgrade invoice).
  const tierChanged = !isFirstActivation && !!tierKey && tierKey !== membership.tier
  // First payment → welcome (with this month's credits called out).
  // Plan change → "you're now on X". Renewal with credits → "your credits
  // refreshed". Renewal with no credits (Club) → nothing extra; the
  // payment-confirmed email covers it. Each keyed on this invoice.
  if (isFirstActivation) {
    void notifyEmail({
      key: 'membership.activated',
      dedupeKey: order.id,
      to: order.email,
      userId: membership.userId,
      content: () =>
        membershipActivated({
          name,
          plan: planLabel,
          discountPct: benefits.permanentDiscountPct,
          peptideCredits: benefits.freePeptideCreditsPerPeriod,
          includesSupplies: benefits.freeBacAndSyringes,
          freeShipping: benefits.freeShipping,
        }),
    })
    void notifyAdmin({
      key: 'admin.membership_new',
      dedupeKey: membership.id,
      inapp: {
        type: 'MEMBERSHIP',
        title: `New member: ${order.user?.name ?? order.email} (${planLabel})`,
        body: `First invoice paid — $${(order.subtotal / 100).toFixed(2)}.`,
        link: '/admin/members',
        entityType: 'Membership',
        entityId: membership.id,
      },
    })
  } else if (tierChanged) {
    void notifyEmail({
      key: 'membership.tier_changed',
      dedupeKey: order.id,
      to: order.email,
      userId: membership.userId,
      content: () =>
        membershipTierChanged({
          name,
          fromPlan: membership.tier !== 'NONE' ? tierPlanName(membership.tier, tierNames) : 'your previous plan',
          toPlan: planLabel,
          peptideCredits: benefits.freePeptideCreditsPerPeriod,
        }),
    })
  } else if (benefits.freePeptideCreditsPerPeriod > 0) {
    void notifyEmail({
      key: 'membership.credits_ready',
      dedupeKey: order.id,
      to: order.email,
      userId: membership.userId,
      content: () =>
        membershipCycleCredits({
          name,
          planLabel,
          peptideCredits: benefits.freePeptideCreditsPerPeriod,
          includesSupplies: benefits.freeBacAndSyringes,
        }),
    })
  }
}


export type ConfirmPaymentResult =
  | { ok: true; alreadyPaid?: boolean; orderId: string; orderNumber?: string; paymentStatus?: string; status?: string }
  | { ok: false; status: number; error: string }

export async function confirmOrderPayment(
  id: string,
  opts: {
    /** Who confirmed it (null: the system, e.g. a $0 member-credit order). */
    actor: { userId?: string | null; userEmail?: string | null } | null
    /** Stored on the order, e.g. zelle_manual_... or member_credit_... */
    paymentId: string
    /** Audit label. */
    source: string
    /** Send the customer "payment received" email (false when the caller sends its own confirmation). */
    customerEmail?: boolean
  },
): Promise<ConfirmPaymentResult> {
  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      orderNumber: true,
      email: true,
      total: true,
      subtotal: true,
      shipping: true,
      tax: true,
      paymentMethod: true,
      paymentStatus: true,
      status: true,
      notes: true,
      userId: true,
      affiliateId: true,
      salesChannel: true,
      items: { select: { name: true, sku: true, quantity: true, price: true, total: true, productId: true, variantId: true } },
      shippingAddress: {
        select: {
          name: true,
          line1: true,
          line2: true,
          city: true,
          state: true,
          zip: true,
          country: true,
        },
      },
      user: { select: { name: true } },
    },
  })

  if (!order) return { ok: false, status: 404, error: 'Order not found' }

  if (order.paymentStatus === 'PAID') return { ok: true, alreadyPaid: true, orderId: order.id }

  // A cancelled/expired Zelle order has already given its store credit back.
  // Marking it paid would ship it with that credit spent twice — refuse and
  // point the admin at re-placing the order instead. Checked on the credit
  // ledger, not the status: an admin can re-open a cancelled order ("Mark
  // Processing") and the credit is still back in the customer's balance.
  const credit = await outstandingOrderCredit(order.id)
  if (credit.restored > 0) {
    return {
      ok: false,
      status: 409,
      error: `This order was cancelled and its $${(credit.restored / 100).toFixed(2)} store credit was returned to the customer. Place a new order for them instead of marking this one paid.`,
    }
  }

  // CLAIM the UNPAID→PAID transition with one conditional update, so a
  // double-click or two admins at once run the pipeline below exactly once.
  // (Was read-then-update: concurrent calls each decremented stock, awarded
  // loyalty points and pushed a membership's renewal date another 30 days.)
  // A refunded order can't be flipped back to PAID here either.
  const claimed = await prisma.order.updateMany({
    where: { id: order.id, paymentStatus: { in: ['UNPAID', 'FAILED'] } },
    data: {
      paymentStatus: 'PAID',
      status: order.status === 'PENDING' ? 'PROCESSING' : order.status,
      // e.g. zelle_manual_... (an admin confirmed the deposit) or
      // member_credit_... (a $0 order covered by credits).
      paymentId: opts.paymentId,
    },
  })
  if (claimed.count !== 1) {
    const now = await prisma.order.findUnique({ where: { id: order.id }, select: { paymentStatus: true } })
    if (now?.paymentStatus === 'PAID') return { ok: true, alreadyPaid: true, orderId: order.id }
    return { ok: false, status: 409, error: `This order's payment is ${now?.paymentStatus ?? 'unknown'}; it can't be marked paid.` }
  }
  const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } })

  // Manual payment confirmation moves money-state — it must be on the trail.
  await logAudit({
    userId: opts.actor?.userId ?? null,
    userEmail: opts.actor?.userEmail ?? null,
    action: 'order.mark_paid',
    entityType: 'Order',
    entityId: order.id,
    metadata: {
      orderNumber: order.orderNumber,
      total: order.total,
      fromStatus: order.status,
      toStatus: updated.status,
      paymentMethod: order.paymentMethod,
      source: opts.source,
    },
  })

  // Membership invoice? Activate the membership instead of routing to a
  // physical facility (memberships have no fulfillment). Membership invoices
  // intentionally DON'T trigger affiliate commissions.
  if (order.notes?.startsWith(MEMBERSHIP_NOTE_PREFIX)) {
    try {
      await activateMembershipFromOrder(order)
    } catch (err) {
      console.error('[mark-paid] membership activation failed:', err)
    }
  } else if (isTrainingInvoice(order.notes)) {
    // Clubhouse training invoice ("TRAINING:<courseId>:<userId>"): open the
    // course for the member (exactly once — unique grant). Like memberships,
    // no fulfilment, stock, loyalty points or affiliate commission.
    try {
      await grantTrainingFromOrder(order)
    } catch (err) {
      console.error('[mark-paid] training grant failed:', err)
    }
  } else {
    // Physical-goods order — route to fulfillment + credit affiliate (if any).
    try {
      await routeOrderToFacilities(order.id)
    } catch (err) {
      console.error('[mark-paid] fulfillment routing failed:', err)
    }

    // Decrement inventory on payment confirmation. Idempotent overall: this
    // whole branch only runs on the UNPAID→PAID transition (a repeat call hits
    // the alreadyPaid early-return). Ported from the order-detail PATCH so both
    // confirm paths now run the same full pipeline.
    const lowStock = (await getSiteConfig()).lowStockThreshold
    for (const item of order.items) {
      try {
        if (item.variantId) {
          // Guarded: never below zero, oversell logged. src/lib/inventory.ts
          const res = await decrementStock(
            { variantId: item.variantId, productId: item.productId, quantity: item.quantity },
            'mark-paid',
          )
          const v = await prisma.productVariant.findUnique({
            where: { id: item.variantId },
            include: { product: { select: { name: true } } },
          })
          if (v && res.remaining <= lowStock) {
            await notifyAdmin({
              key: 'admin.low_stock',
              dedupeKey: `variant:${v.id}:order:${order.id}`,
              inapp: {
                type: 'LOW_STOCK',
                title: `Low stock: ${v.product.name} (${v.name})`,
                body: `Variant inventory is at ${res.remaining}.`,
                link: `/admin/products/${v.productId}/edit`,
                entityType: 'ProductVariant',
                entityId: v.id,
              },
            })
          }
        } else {
          const res = await decrementStock(
            { productId: item.productId, quantity: item.quantity },
            'mark-paid',
          )
          const p = await prisma.product.findUnique({ where: { id: item.productId } })
          if (p && res.remaining <= lowStock) {
            await notifyAdmin({
              key: 'admin.low_stock',
              dedupeKey: `product:${p.id}:order:${order.id}`,
              inapp: {
                type: 'LOW_STOCK',
                title: `Low stock: ${p.name}`,
                body: `Product inventory is at ${res.remaining}.`,
                link: `/admin/products/${p.id}/edit`,
                entityType: 'Product',
                entityId: p.id,
              },
            })
          }
        }
      } catch (err) {
        console.error('[mark-paid] inventory decrement failed:', err)
      }
    }

    // Loyalty points — award after payment confirmation (not at placement)
    // so partial-pay or cancelled orders never earn points. Memberships
    // intentionally don't earn loyalty either (handled by the early return
    // above). Wholesale orders earn no points and pay no affiliate
    // commission: they are invoiced at wholesale prices.
    const isWholesale = order.salesChannel === 'WHOLESALE'
    if (order.userId && !isWholesale) {
      try {
        await awardPointsForOrder({
          userId: order.userId,
          orderId: order.id,
          orderTotal: order.total,
        })
      } catch (err) {
        console.error('[mark-paid] loyalty award failed:', err)
      }
    }
    // Refer a friend: both sides get store credit on the friend's first paid
    // store order (exactly once; off while the reward settings are 0).
    if (order.userId && !isWholesale) {
      try {
        await awardCustomerReferral(order.id)
      } catch (err) {
        console.error('[mark-paid] referral reward failed:', err)
      }
    }

    if (order.affiliateId && !isWholesale) {
      try {
        const aff = await prisma.affiliate.findUnique({
          where: { id: order.affiliateId },
          select: {
            id: true,
            commissionRate: true,
            user: { select: { name: true, email: true } },
          },
        })
        if (aff) {
          // Commission is paid on GROSS PRODUCT VALUE (subtotal), not the
          // post-discount total — otherwise a member whose credits zero the
          // payable total ($0) would earn the affiliate $0 despite driving a
          // real product sale. (Edward, 2026-06-12.)
          const amount = Math.round(order.subtotal * aff.commissionRate)
          // Idempotent: only create one commission per (affiliate, order).
          const existing = await prisma.affiliateCommission.findFirst({
            where: { affiliateId: aff.id, orderId: order.id },
            select: { id: true },
          })
          if (!existing) {
            await prisma.affiliateCommission.create({
              data: {
                affiliateId: aff.id,
                orderId: order.id,
                amount,
                status: 'PENDING',
              },
            })
            await prisma.affiliate.update({
              where: { id: aff.id },
              data: { totalEarned: { increment: amount } },
            })
            // Tell the affiliate they earned — this relay was missing entirely.
            void notifyEmail({
              key: 'affiliate.commission_earned',
              dedupeKey: order.id,
              to: aff.user?.email,
              content: () =>
                commissionEarned({
                  name: aff.user?.name ?? 'there',
                  amount,
                  orderNumber: order.orderNumber,
                }),
            })
          }
        }
      } catch (err) {
        console.error('[mark-paid] affiliate commission failed:', err)
      }
    }
  }

  // Customer "we got your payment" email — fire-and-forget, once per order
  // (the order-screen PATCH path uses the same key).
  // (Membership invoices get it too — a Club renewal has no other email.)
  if (opts.customerEmail !== false) {
    const isWholesaleOrder = order.salesChannel === 'WHOLESALE'
    void notifyEmail({
      key: isWholesaleOrder ? 'wholesale.payment_received' : 'order.payment_received',
      dedupeKey: order.id,
      to: order.email,
      userId: order.userId,
      content: () =>
        zellePaymentConfirmed({
          orderNumber: order.orderNumber,
          customerName: order.shippingAddress?.name || order.user?.name || 'there',
          total: order.total,
          wholesale: isWholesaleOrder,
        }),
    })
  }

  // Admin "go ship this" email — only for physical orders (not memberships).
  // Manual fulfillment phase: this is the trigger telling the owner the
  // money's in hand and the package can go out the door.
  if (!order.notes?.startsWith(MEMBERSHIP_NOTE_PREFIX) && !isTrainingInvoice(order.notes)) {
    void (async () => {
      try {
        if (!order.shippingAddress) return
        const itemsList = order.items
          .map(
            (it) =>
              `  • ${it.name}${it.sku ? ` [${it.sku}]` : ''} × ${it.quantity}  ($${(it.total / 100).toFixed(2)})`,
          )
          .join('\n')
        const a = order.shippingAddress
        const address = [
          a.name,
          a.line1,
          a.line2,
          `${a.city}, ${a.state} ${a.zip}`,
          a.country ?? 'US',
        ]
          .filter(Boolean)
          .join('\n')
        const text = `Order #${order.orderNumber} is PAID — ready to ship.

Items:
${itemsList}

Subtotal: $${(order.subtotal / 100).toFixed(2)}
Shipping: $${(order.shipping / 100).toFixed(2)}
Tax:      $${(order.tax / 100).toFixed(2)}
Total:    $${(order.total / 100).toFixed(2)}

Ship to:
${address}

Customer email: ${order.email}

Open in admin: ${process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'}/admin/orders/${order.id}`
        const itemsHtml = order.items
          .map(
            (it) =>
              `<tr><td style="padding:4px 8px 4px 0;color:#e5e7eb;font-size:13px;">${it.name}${it.sku ? ` <code style="color:#888;font-size:11px;">[${it.sku}]</code>` : ''} × ${it.quantity}</td><td align="right" style="padding:4px 0;color:#fff;font-family:ui-monospace;font-size:13px;">$${(it.total / 100).toFixed(2)}</td></tr>`,
          )
          .join('')
        const html = `<!doctype html><html><body style="margin:0;background:#0c0e1a;color:#cbd5e1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:32px 16px;">
<div style="max-width:600px;margin:0 auto;background:rgba(20,24,42,0.7);border:1px solid rgba(16,185,129,0.4);border-radius:14px;padding:24px 28px;">
  <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#34d399;margin-bottom:6px;">Ready to ship — payment confirmed</div>
  <h1 style="margin:0 0 14px;font-size:22px;color:#fff;">Order #${order.orderNumber}</h1>
  <div style="background:#0c0e1a;border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:14px;margin:0 0 14px;">
    <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.08em;color:#9ca3af;text-transform:uppercase;">Items</p>
    <table width="100%" cellpadding="0" cellspacing="0" border="0">${itemsHtml}</table>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px;border-top:1px dashed rgba(255,255,255,0.1);padding-top:10px;">
      <tr><td style="font-size:13px;color:#9ca3af;">Subtotal</td><td align="right" style="font-size:13px;color:#e5e7eb;font-family:ui-monospace;">$${(order.subtotal / 100).toFixed(2)}</td></tr>
      <tr><td style="font-size:13px;color:#9ca3af;">Shipping</td><td align="right" style="font-size:13px;color:#e5e7eb;font-family:ui-monospace;">$${(order.shipping / 100).toFixed(2)}</td></tr>
      <tr><td style="font-size:13px;color:#9ca3af;">Tax</td><td align="right" style="font-size:13px;color:#e5e7eb;font-family:ui-monospace;">$${(order.tax / 100).toFixed(2)}</td></tr>
      <tr><td style="padding-top:6px;font-size:14px;color:#fff;font-weight:700;">Total paid</td><td align="right" style="padding-top:6px;font-size:16px;color:#fff;font-weight:700;font-family:ui-monospace;">$${(order.total / 100).toFixed(2)}</td></tr>
    </table>
  </div>
  <div style="background:#0c0e1a;border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:14px;margin:0 0 14px;">
    <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.08em;color:#9ca3af;text-transform:uppercase;">Ship to</p>
    <p style="margin:0;font-size:13px;color:#e5e7eb;line-height:1.5;">
      ${a.name}<br/>${a.line1}<br/>${a.line2 ? a.line2 + '<br/>' : ''}${a.city}, ${a.state} ${a.zip}<br/>${a.country ?? 'US'}
    </p>
    <p style="margin:10px 0 0;font-size:12px;color:#9ca3af;">Customer email: ${order.email}</p>
  </div>
  <div style="text-align:center;margin:18px 0;">
    <a href="${process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'}/admin/orders/${order.id}" style="display:inline-block;background:#10b981;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:9px;">Open order in admin</a>
  </div>
  <p style="margin:0;font-size:12px;color:#94a3b8;">Manual-fulfillment phase: paste the address above into your label tool and ship.</p>
</div></body></html>`
        await notifyAdmin({
          key: 'admin.payment_received',
          dedupeKey: order.id,
          inapp: {
            type: 'PAYMENT_RECEIVED',
            title: `Paid — ship #${order.orderNumber}`,
            body: `$${(order.total / 100).toFixed(2)} · ${a.name}, ${a.city}, ${a.state}`,
            link: `/admin/orders/${order.id}`,
            entityType: 'Order',
            entityId: order.id,
          },
          email: {
            subject: `[ship] #${order.orderNumber} paid — $${(order.total / 100).toFixed(2)} — ${order.shippingAddress.city}, ${order.shippingAddress.state}`,
            html,
            text,
          },
        })
      } catch (err) {
        console.error('[mark-paid] admin ship-alert email failed:', err)
      }
    })()
  }

  return {
    ok: true,
    orderId: updated.id,
    orderNumber: updated.orderNumber,
    paymentStatus: updated.paymentStatus,
    status: updated.status,
  }
}
