import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { sendOwnerSms } from '@/lib/sms'
import { wholesaleOrderAdminAlert, wholesaleOrderReceived } from '@/lib/email-templates'
import { createAdminNotification } from '@/lib/notifications'
import { checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { generateOrderNumber } from '@/lib/utils'
import { getZelleIdentity } from '@/lib/zelle'
import {
  WHOLESALE_INVOICE_NOTE,
  WholesaleLineError,
  formatCents,
  getWholesaleAccess,
  getWholesaleMinOrderCents,
  priceWholesaleLines,
  wholesaleOrderSchema,
} from '@/lib/wholesale'

export const dynamic = 'force-dynamic'

/**
 * Places a wholesale order from /wholesale/portal.
 *
 * Approved, linked accounts only. Every line is re-priced from
 * ProductEconomics.wholesalePrice — any price in the request body is ignored.
 * Below the minimum (site setting `wholesale.minOrderCents`) is refused.
 * No member discount, peptide credits, store credit, loyalty points,
 * discount codes or affiliate attribution apply to wholesale orders.
 * Shipping and tax are 0 here: they go on the invoice.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Please sign in to your wholesale account.' }, { status: 401 })
  }
  const access = await getWholesaleAccess({ id: session.user.id, email: session.user.email })
  if (access.kind !== 'account' || !access.approved) {
    return NextResponse.json({ error: 'Your wholesale account is not approved for ordering.' }, { status: 403 })
  }
  const account = access.account

  const rl = checkRateLimitKey(`wholesale-order:${session.user.id}`, { limit: 10, windowMs: 60 * 60_000 })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)

  const body = await req.json().catch(() => null)
  const parsed = wholesaleOrderSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Please check your order.' }, { status: 400 })
  }
  const data = parsed.data

  let priced: Awaited<ReturnType<typeof priceWholesaleLines>>
  try {
    priced = await priceWholesaleLines(data.items)
  } catch (err) {
    if (err instanceof WholesaleLineError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }

  const minimum = await getWholesaleMinOrderCents()
  if (priced.subtotal < minimum) {
    return NextResponse.json(
      {
        error: `Wholesale orders start at ${formatCents(minimum)}. Your order is ${formatCents(priced.subtotal)} — add ${formatCents(minimum - priced.subtotal)} more.`,
        minimum,
        subtotal: priced.subtotal,
      },
      { status: 400 },
    )
  }

  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { id: true, email: true } })
  const a = data.shippingAddress
  const addressData = {
    name: a.name,
    line1: a.line1,
    line2: a.line2 || null,
    city: a.city,
    state: a.state,
    zip: a.zip,
    country: 'US',
    phone: account.phone,
  }

  const paymentLabel = data.paymentMethod === 'paylink' ? 'Pay link requested' : 'Zelle'
  const notes = [
    `WHOLESALE · ${account.businessName} · ${paymentLabel}`,
    WHOLESALE_INVOICE_NOTE,
    data.notes ? `Buyer notes: ${data.notes}` : null,
  ]
    .filter(Boolean)
    .join('\n')

  const order = await prisma.$transaction(async (tx) => {
    const address =
      (await tx.address.findFirst({ where: { userId: user.id, line1: addressData.line1, zip: addressData.zip } })) ??
      (await tx.address.create({ data: { userId: user.id, ...addressData } }))
    return tx.order.create({
      data: {
        orderNumber: generateOrderNumber(),
        userId: user.id,
        email: user.email,
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        paymentMethod: data.paymentMethod,
        salesChannel: 'WHOLESALE',
        subtotal: priced.subtotal,
        discount: 0,
        shipping: 0,
        tax: 0,
        total: priced.subtotal,
        notes,
        shippingAddressId: address.id,
        items: {
          create: priced.lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            name: l.name,
            sku: l.sku,
            price: l.price,
            quantity: l.quantity,
            total: l.total,
          })),
        },
      },
    })
  })

  const zelle = data.paymentMethod === 'zelle' ? await getZelleIdentity() : null
  const items = priced.lines.map((l) => ({ name: l.name, quantity: l.quantity, price: l.price, total: l.total }))
  const shippingAddress = { ...addressData }

  await createAdminNotification({
    type: 'ORDER_NEW',
    title: `Wholesale order ${order.orderNumber}${data.paymentMethod === 'paylink' ? ' — send a pay link' : ''}`,
    body: `${account.businessName} · ${formatCents(priced.subtotal)} · ${paymentLabel}`,
    link: `/admin/orders/${order.id}`,
    entityType: 'Order',
    entityId: order.id,
  })

  void (async () => {
    try {
      const buyer = wholesaleOrderReceived({
        orderNumber: order.orderNumber,
        contactName: account.contactName,
        businessName: account.businessName,
        paymentMethod: data.paymentMethod,
        subtotal: priced.subtotal,
        items,
        shippingAddress,
        zelle,
      })
      await sendEmail({ to: user.email, subject: buyer.subject, html: buyer.html, text: buyer.text })

      const adminEmail = process.env.ADMIN_EMAIL
      if (adminEmail) {
        const alert = wholesaleOrderAdminAlert({
          orderId: order.id,
          orderNumber: order.orderNumber,
          businessName: account.businessName,
          contactName: account.contactName,
          email: user.email,
          phone: account.phone,
          paymentMethod: data.paymentMethod,
          subtotal: priced.subtotal,
          items,
          shippingAddress,
          notes: data.notes,
        })
        await sendEmail({ to: adminEmail, subject: alert.subject, html: alert.html, text: alert.text, replyTo: user.email })
      }
      void sendOwnerSms(
        data.paymentMethod === 'paylink'
          ? `Vitality wholesale: ${account.businessName} ordered ${formatCents(priced.subtotal)} (${order.orderNumber}) — SEND A PAY LINK to ${user.email}.`
          : `Vitality wholesale: ${account.businessName} ordered ${formatCents(priced.subtotal)} (${order.orderNumber}) — paying by Zelle. Mark paid in admin when funds land.`,
      )
    } catch (err) {
      console.error('[wholesale/orders] notification failed:', err)
    }
  })()

  return NextResponse.json({
    orderId: order.id,
    orderNumber: order.orderNumber,
    subtotal: order.subtotal,
    total: order.total,
    paymentMethod: data.paymentMethod,
    zelle: zelle?.primary ? { primary: zelle.primary, displayName: zelle.displayName ?? null, altHandle: zelle.altHandle ?? null } : null,
  })
}
