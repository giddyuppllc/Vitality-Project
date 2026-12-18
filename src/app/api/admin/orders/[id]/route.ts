import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import {
  orderShipped,
  orderDelivered,
  orderRefunded,
} from '@/lib/email-templates'
import { logAudit } from '@/lib/audit'
import { createAdminNotification } from '@/lib/notifications'
import { z } from 'zod'
import { decrementStock } from '@/lib/inventory'
import { outstandingOrderCredit, restoreOrderCredit } from '@/lib/order-credit'
import { grantTrainingFromOrder, isTrainingInvoice } from '@/lib/vip/training-invoice'
import { awardPointsForOrder } from '@/lib/loyalty'

const LOW_STOCK_THRESHOLD = 5

const updateSchema = z.object({
  status: z.enum(['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'REFUNDED']).optional(),
  // Refund payment-statuses are intentionally NOT settable here: they must go
  // through /api/admin/orders/[id]/refund, which creates the canonical Refund
  // row, enforces the cumulative cap, and moves the money. Allowing them on this
  // generic PATCH let an admin mark an order REFUNDED with no Refund record,
  // no cap check, and no money moved.
  paymentStatus: z.enum(['UNPAID', 'PAID', 'FAILED']).optional(),
  trackingNumber: z.string().optional(),
  trackingUrl: z.string().optional(),
  notes: z.string().optional(),
})

export const dynamic = 'force-dynamic'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const data = updateSchema.parse(await req.json())

    // Snapshot the order BEFORE update so we can detect status transitions
    const prev = await prisma.order.findUnique({
      where: { id },
      include: {
        user: { select: { name: true, email: true } },
      },
    })
    if (!prev) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    // Membership invoices carry "MEMBERSHIP:<id>:<tier>" in notes — it is what
    // mark-paid reads to activate the membership. Overwriting it from the
    // Internal Notes box silently broke activation, so it can't be edited.
    if (
      data.notes !== undefined &&
      (prev.notes?.startsWith('MEMBERSHIP:') || isTrainingInvoice(prev.notes)) &&
      data.notes !== prev.notes
    ) {
      return NextResponse.json(
        { error: 'This is a membership invoice — its notes hold the activation marker and can’t be edited.' },
        { status: 400 },
      )
    }

    // Payment confirmation now goes through the canonical /mark-paid pipeline
    // (the order-detail button uses it). This branch only fires on a genuine
    // UNPAID→PAID transition so re-saving an already-paid order can't double-
    // decrement inventory or re-credit commission.
    let runPaidPipeline = false
    if (data.paymentStatus === 'PAID' && prev.paymentStatus !== 'PAID') {
      // Same guard as mark-paid: an order whose store credit was already
      // returned (cancelled / expired) can't be marked paid — the customer
      // would get the goods and keep the credit.
      const credit = await outstandingOrderCredit(id)
      if (credit.restored > 0) {
        return NextResponse.json(
          {
            error: `This order was cancelled and its $${(credit.restored / 100).toFixed(2)} store credit was returned to the customer. Place a new order for them instead of marking this one paid.`,
          },
          { status: 409 },
        )
      }
      // Claim the transition so two saves can't both run the pipeline.
      const claimed = await prisma.order.updateMany({
        where: { id, paymentStatus: { in: ['UNPAID', 'FAILED'] } },
        data: { paymentStatus: 'PAID' },
      })
      runPaidPipeline = claimed.count === 1
    }
    if (runPaidPipeline && isTrainingInvoice(prev.notes)) {
      // Clubhouse training invoice: open the course (exactly once) instead of
      // the physical-goods pipeline below — no stock, no commission.
      await grantTrainingFromOrder(prev).catch((err) => console.error('[admin/orders] training grant failed:', err))
    } else if (runPaidPipeline) {
      const order = await prisma.order.findUnique({
        where: { id: id },
        include: { items: true },
      })
      // Wholesale orders (invoiced at wholesale prices) never pay affiliate
      // commission or earn loyalty points — same rule as mark-paid.
      const isWholesale = order?.salesChannel === 'WHOLESALE'
      if (order?.affiliateId && !isWholesale) {
        const affiliate = await prisma.affiliate.findUnique({ where: { id: order.affiliateId } })
        if (affiliate) {
          // Gross product value (subtotal), not post-discount total — see
          // mark-paid route. Idempotent: exactly one commission per
          // (affiliate, order) so re-saving a paid order can't double-pay
          // (the old upsert keyed on a synthetic id that never matched the
          // real cuid, so it created a new row + double-incremented every time).
          const commission = Math.round(order.subtotal * affiliate.commissionRate)
          const existing = await prisma.affiliateCommission.findFirst({
            where: { affiliateId: affiliate.id, orderId: order.id },
            select: { id: true },
          })
          if (!existing) {
            await prisma.affiliateCommission.create({
              data: { affiliateId: affiliate.id, orderId: order.id, amount: commission, status: 'PENDING' },
            })
            await prisma.affiliate.update({
              where: { id: affiliate.id },
              data: { totalEarned: { increment: commission } },
            })
          }
        }
      }
      // Decrement inventory on payment confirmation
      if (order) {
        for (const item of order.items) {
          if (item.variantId) {
            // Guarded: never below zero, oversell logged. src/lib/inventory.ts
            const res = await decrementStock(
              { variantId: item.variantId, productId: item.productId, quantity: item.quantity },
              'order-patch',
            )
            const v = await prisma.productVariant.findUnique({
              where: { id: item.variantId },
              include: { product: { select: { name: true } } },
            })
            if (v && res.remaining <= LOW_STOCK_THRESHOLD) {
              await createAdminNotification({
                type: 'LOW_STOCK',
                title: `Low stock: ${v.product.name} (${v.name})`,
                body: `Variant inventory is at ${res.remaining}.`,
                link: `/admin/products/${v.productId}/edit`,
                entityType: 'ProductVariant',
                entityId: v.id,
              })
            }
          } else {
            const res = await decrementStock(
              { productId: item.productId, quantity: item.quantity },
              'order-patch',
            )
            const p = await prisma.product.findUnique({ where: { id: item.productId } })
            if (p && res.remaining <= LOW_STOCK_THRESHOLD) {
              await createAdminNotification({
                type: 'LOW_STOCK',
                title: `Low stock: ${p.name}`,
                body: `Product inventory is at ${res.remaining}.`,
                link: `/admin/products/${p.id}/edit`,
                entityType: 'Product',
                entityId: p.id,
              })
            }
          }
        }
      }
      // Purchase points-back (tier-scaled for members, lib/loyalty.ts) — the
      // same award mark-paid makes. Keyed `purchase:<orderId>`, so an order
      // paid through either path earns exactly once. Membership invoices
      // earn nothing (as in mark-paid).
      if (order?.userId && !isWholesale && !prev.notes?.startsWith('MEMBERSHIP:')) {
        await awardPointsForOrder({ userId: order.userId, orderId: order.id, orderTotal: order.total }).catch((err) =>
          console.error('[admin/orders] loyalty award failed:', err),
        )
      }
    }

    const updated = await prisma.order.update({ where: { id: id }, data })

    // A cancelled/refunded Zelle order gives back the store credit it spent
    // (exactly once — lib/order-credit.ts). Card orders are untouched.
    if (
      (data.status === 'CANCELLED' && prev.status !== 'CANCELLED') ||
      (data.status === 'REFUNDED' && prev.status !== 'REFUNDED')
    ) {
      await restoreOrderCredit(id, data.status === 'CANCELLED' ? 'cancelled' : 'refunded').catch((err) =>
        console.error('[admin/orders] store-credit restore failed:', err),
      )
    }

    // Detect status transitions that should trigger customer emails
    const customerName = prev.user?.name || 'there'
    const customerEmail = prev.email

    const becameShipped =
      data.status === 'SHIPPED' && prev.status !== 'SHIPPED'
    const becameDelivered =
      data.status === 'DELIVERED' && prev.status !== 'DELIVERED'
    // paymentStatus REFUNDED is no longer settable here (refunds go through the
    // /refund route, which sends its own refund email), so this only reacts to a
    // manual order-status flip to REFUNDED.
    const becameRefunded =
      data.status === 'REFUNDED' && prev.status !== 'REFUNDED'

    if (becameShipped || becameDelivered || becameRefunded) {
      void (async () => {
        try {
          if (becameShipped) {
            const tpl = orderShipped({
              orderNumber: updated.orderNumber,
              customerName,
              trackingNumber: updated.trackingNumber,
              trackingUrl: updated.trackingUrl,
              carrier: null,
            })
            await sendEmail({
              to: customerEmail,
              subject: tpl.subject,
              html: tpl.html,
              text: tpl.text,
            })
          } else if (becameDelivered) {
            const tpl = orderDelivered({
              orderNumber: updated.orderNumber,
              customerName,
            })
            await sendEmail({
              to: customerEmail,
              subject: tpl.subject,
              html: tpl.html,
              text: tpl.text,
            })
          } else if (becameRefunded) {
            const tpl = orderRefunded({
              orderNumber: updated.orderNumber,
              customerName,
              amount: updated.total,
            })
            await sendEmail({
              to: customerEmail,
              subject: tpl.subject,
              html: tpl.html,
              text: tpl.text,
            })
          }
        } catch (err) {
          console.error('Order status email failed:', err)
        }
      })()
    }

    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: becameRefunded
        ? 'order.refund'
        : data.status
        ? `order.status.${data.status.toLowerCase()}`
        : 'order.update',
      entityType: 'Order',
      entityId: id,
      metadata: data,
    })

    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof z.ZodError) {
      const msg = error.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ')
      return NextResponse.json({ error: msg }, { status: 400 })
    }
    console.error('Order update error:', error)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      items: { include: { product: { select: { name: true, slug: true } } } },
      user: { select: { name: true, email: true } },
      shippingAddress: true,
    },
  })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(order)
}
