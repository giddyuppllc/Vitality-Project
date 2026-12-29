import { NextRequest, NextResponse } from 'next/server'
import { confirmOrderPayment } from '@/lib/order-payment'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getZelleIdentity as getSharedZelleIdentity } from '@/lib/zelle'
import { generateOrderNumber, formatPrice } from '@/lib/utils'
import { resolveTenantFromHost } from '@/lib/tenant'
import { sendOwnerSms } from '@/lib/sms'
import { notifyAdmin, notifyEmail } from '@/lib/notify'
import {
  zelleOrderInstructions,
  zelleOrderAdminAlert,
  orderConfirmation,
} from '@/lib/email-templates'
import { calculateShipping } from '@/lib/shipping'
import { calculateTaxAsync } from '@/lib/tax'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { computeCartTotal, UnorderableLineError } from '@/lib/pricing'
import { lineName, resolveUnit } from '@/lib/product-price'
import { consumePeptideCredits, PeptideCreditsChangedError } from '@/lib/membership'
import { getTierBenefits } from '@/lib/tier-benefits'
import {
  InsufficientCreditError,
  plannedCreditUse,
  spendCreditForOrder,
} from '@/lib/order-credit'
import { InsufficientPointsError, maxRedeemablePoints, redeemPointsInTx } from '@/lib/loyalty'
import { resolveOrderAffiliate } from '@/lib/affiliate-tracking'
import {
  claimDiscountCodeUse,
  DiscountCodeError,
  normalizeDiscountCode,
  priceDiscountCode,
} from '@/lib/checkout-discount'
import { z } from 'zod'

// Shared system user that owns guest shipping-address rows (Address.userId is a
// required FK). Guest ORDERS themselves stay userId:null with the real customer
// email on the order — this user only anchors the address snapshot.
async function getOrCreateGuestUserId(): Promise<string> {
  const guest = await prisma.user.upsert({
    where: { email: 'guest-orders@vitalityproject.global' },
    update: {},
    create: { email: 'guest-orders@vitalityproject.global', name: 'Guest Orders' },
  })
  return guest.id
}

// Customer-driven Zelle checkout. Creates an order in PENDING / UNPAID state
// with paymentMethod = 'zelle'. No money has changed hands at this point —
// admin manually confirms via /api/admin/orders/:id/mark-paid once the Zelle
// deposit appears in the receiving account, which is what releases fulfillment.
const zelleCheckoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string(),
        variantId: z.string().optional(),
        quantity: z.number().int().min(1),
      }),
    )
    .min(1, 'Cart is empty'),
  email: z.string().email(),
  // Either a typed address, or (signed-in only) the id of one of the
  // shopper's saved addresses. A saved id is re-read from the database and
  // must belong to the signed-in user; the typed fields are then ignored.
  shippingAddress: z
    .object({
      name: z.string().min(1),
      line1: z.string().min(1),
      line2: z.string().optional(),
      city: z.string().min(1),
      state: z.string().min(2),
      zip: z.string().min(3),
      country: z.string().default('US'),
    })
    .optional(),
  addressId: z.string().min(1).optional(),
  // Signed-in shoppers: keep a typed address in their address book (the
  // default, as before) or use it for this order only.
  saveAddress: z.boolean().optional().default(true),
  discountCode: z.string().optional(),
  // Optional loyalty redemption — points to spend on this order. Server
  // validates against the user's current balance before applying.
  loyaltyPointsToRedeem: z.number().int().min(0).optional(),
  // Spend available store credit (monthly clubhouse rewards, refunds, grants)
  // against this order. On by default for signed-in customers; the checkout
  // shows a toggle. Guests and tenant/B2B orders never spend credit.
  useStoreCredit: z.boolean().optional().default(true),
})

async function getZelleConfig(): Promise<{
  // `email` here is the *primary identifier* shown to the customer — could
  // actually be a phone number if the business registered Zelle by phone
  // (e.g., Vertex Research Supply uses a phone-only Zelle). Template label
  // "Send Zelle to" is generic enough to work for either.
  email: string
  displayName?: string
  phone?: string
}> {
  // One source of truth (lib/zelle): phone first, then the Zelle tag/email;
  // never a hardcoded fallback.
  const z = await getSharedZelleIdentity()
  return {
    email: z.primary,
    displayName: z.displayName,
    phone: z.altHandle,
  }
}

export async function POST(req: NextRequest) {
  // Throttle order placement per IP — limits order spam.
  const limited = checkRateLimit(req, 'checkout-zelle', { limit: 10, windowMs: 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)

  // Tracks a discount-code use we atomically claimed below, so we can release it
  // if the order ultimately fails to be created (see the catch at the bottom).
  let claimedDiscountCodeId: string | null = null

  try {
    const session = await getServerSession(authOptions)
    // Guest checkout allowed: no session → the order is a true guest order
    // (userId null, real email on the order). Only the shipping Address row needs
    // an owner, so guest addresses are parented to a system "guest orders" user.
    const userId = session?.user?.id ?? null

    const host =
      req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? ''
    const { tenantSlug, isReserved } = resolveTenantFromHost(host)

    let organizationId: string | undefined
    let locationId: string | undefined
    let clientId: string | undefined
    let salesChannel: 'DIRECT' | 'CLIENT_PORTAL' = 'DIRECT'

    if (tenantSlug && !isReserved) {
      const org = await prisma.organization.findUnique({
        where: { slug: tenantSlug },
      })
      if (!org) {
        return NextResponse.json(
          { error: 'Organization not found' },
          { status: 404 },
        )
      }
      organizationId = org.id
      salesChannel = 'CLIENT_PORTAL'
      const client = userId
        ? await prisma.orgClient.findUnique({
            where: {
              organizationId_userId: { organizationId: org.id, userId },
            },
          })
        : null
      if (client) {
        clientId = client.id
        locationId = client.locationId ?? undefined
      }
    }

    const body = await req.json()
    const parsed = zelleCheckoutSchema.parse(body)

    // The address this order ships to. A saved address is only ever looked up
    // together with the signed-in user's id, so an id from someone else's
    // address book (or a guest sending any id) is refused, never used.
    let savedAddress: Awaited<ReturnType<typeof prisma.address.findFirst>> = null
    if (parsed.addressId) {
      if (!userId) {
        return NextResponse.json({ error: 'Sign in to ship to a saved address' }, { status: 400 })
      }
      savedAddress = await prisma.address.findFirst({ where: { id: parsed.addressId, userId } })
      if (!savedAddress) {
        return NextResponse.json({ error: 'That saved address was not found. Please choose another or enter a new one.' }, { status: 400 })
      }
    } else if (!parsed.shippingAddress) {
      return NextResponse.json({ error: 'Please enter a shipping address' }, { status: 400 })
    }
    const data = {
      ...parsed,
      shippingAddress: savedAddress
        ? {
            name: savedAddress.name,
            line1: savedAddress.line1,
            line2: savedAddress.line2 ?? undefined,
            city: savedAddress.city,
            state: savedAddress.state,
            zip: savedAddress.zip,
            country: savedAddress.country,
          }
        : parsed.shippingAddress!,
    }

    const productIds = data.items.map((i) => i.productId)
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, status: 'ACTIVE' },
      include: { variants: true },
    })

    let subtotal = 0
    const orderItems = data.items.map((item) => {
      const product = products.find((p) => p.id === item.productId)
      if (!product) {
        throw new UnorderableLineError(`Product ${item.productId} not found or inactive`)
      }
      // The size this line buys and its price: the same rule as the cart
      // engine (lib/product-price resolveUnit). A variantId that isn't this
      // product's is refused (it used to fall back to the product's price and
      // store the foreign variantId); a product sold in sizes must be ordered
      // in one (Selank: $45 product price vs $74 for the only size sold).
      const unit = resolveUnit(product, item.variantId)
      if (!unit.ok) {
        throw new UnorderableLineError(
          unit.reason === 'variant-not-found'
            ? `The selected option for ${product.name} is no longer available`
            : `Please choose a size for ${product.name}`,
        )
      }
      const variant = unit.variant
      const price = unit.price
      // `??` falls back on null/undefined but NOT on 0, so a variant saved
      // without a price resolves to 0 and this line would be sold for nothing.
      // Refuse the order rather than charge $0 or silently substitute the
      // product price, which nobody set for this variant. Member freebies are
      // appended after this loop and are unaffected.
      if (!Number.isFinite(price) || price <= 0) {
        throw new UnorderableLineError(
          `No price set for ${product.name}${variant ? ` — ${variant.name}` : ''}`,
        )
      }
      const itemTotal = price * item.quantity
      subtotal += itemTotal
      return {
        productId: product.id,
        variantId: variant?.id ?? undefined,
        name: lineName(product.name, variant),
        sku: variant?.sku ?? product.sku ?? undefined,
        price,
        quantity: item.quantity,
        total: itemTotal,
      }
    })

    // Membership pricing — run the cart through the single pricing engine so
    // the member discount, bundle discount, and peptide credits all reach the
    // REAL order (the inline subtotal above doesn't know about them).
    const membership = userId
      ? await prisma.membership.findUnique({ where: { userId } })
      : null
    // Price through the single engine for EVERYONE, including guests. The cart
    // display (/api/cart) runs computeCartTotal with a null userId and shows the
    // bundle discount to anonymous shoppers, so the order MUST too. Previously
    // `priced` was gated on `userId`, so guest orders silently dropped the bundle
    // discount and charged full price while the cart showed it discounted — a
    // display != charge overcharge on every guest bundle order. Member and
    // peptide-credit discounts stay zero for guests (they require a userId).
    const priced = await computeCartTotal(
      data.items.map((i) => ({
        productId: i.productId,
        variantId: i.variantId ?? null,
        quantity: i.quantity,
      })),
      { userId: userId ?? null },
    ).catch(() => null)
    const membershipDiscount = priced
      ? priced.member.discountCents +
        priced.bundle.discountCents +
        priced.stacks.discountCents +
        priced.member.creditDiscountCents +
        priced.promo.discountCents
      : 0
    const peptideCreditsApplied = priced?.member.peptideCreditsApplied ?? 0

    let discount = membershipDiscount
    // Every rule set on the code is enforced (lib/checkout-discount.ts); a code
    // that exists but doesn't apply is refused with its reason (400) instead
    // of being silently dropped or misapplied. Unknown codes (e.g. affiliate
    // codes typed into the same box) are not an error.
    const pricedCode = await priceDiscountCode(data.discountCode, {
      userId,
      subtotal,
      // Stacks on the post-membership amount so it never over-discounts.
      base: subtotal - membershipDiscount,
      items: data.items,
      lines: priced?.lines.filter((l) => l.available),
    })
    let codeFreeShipping = false
    if (pricedCode) {
      // Atomically CLAIM one use BEFORE applying the discount (conditional on
      // usedCount < maxUses), so concurrent checkouts can't redeem past the cap.
      if (!(await claimDiscountCodeUse(pricedCode))) {
        throw new DiscountCodeError('Code usage limit reached')
      }
      claimedDiscountCodeId = pricedCode.id
      discount += pricedCode.amount
      codeFreeShipping = pricedCode.freeShipping
    }

    // Loyalty redemption — validate balance and convert to discount cents.
    // 1 point = 1 cent. The redemption is applied AFTER discount-code discount
    // but BEFORE shipping/tax so points reduce the taxable base too. The
    // actual ledger mutation happens after the Order row is created so we
    // can pass orderId into redeemPointsForOrder.
    let loyaltyPointsToUse = 0
    let loyaltyDiscount = 0
    if (
      userId && // guests have no loyalty account
      data.loyaltyPointsToRedeem &&
      data.loyaltyPointsToRedeem > 0 &&
      !locationId // never redeem on B2B tenant orders
    ) {
      const account = await prisma.loyaltyAccount.findUnique({
        where: { userId },
        select: { points: true },
      })
      const available = account?.points ?? 0
      // Cap to the remaining subtotal after discount-code so the order
      // never goes negative on the cart total.
      const remainingAfterDiscount = Math.max(0, subtotal - discount)
      loyaltyPointsToUse = Math.max(
        0,
        Math.min(data.loyaltyPointsToRedeem, available, await maxRedeemablePoints(remainingAfterDiscount)),
      )
      loyaltyDiscount = loyaltyPointsToUse // 1pt = 1c
    }

    // The tier's LIVE free shipping (lib/tier-benefits) or a live
    // free-shipping promo — resolved by the pricing engine, as the cart shows.
    const memberFreeShipping = priced?.freeShipping ?? false
    const shippingCost = memberFreeShipping || codeFreeShipping
      ? 0
      : (
          await calculateShipping(
            subtotal,
            data.shippingAddress.country,
            data.shippingAddress.state,
          )
        ).rate
    const taxableBase = Math.max(0, subtotal - discount - loyaltyDiscount)
    const taxAmount = await calculateTaxAsync(
      taxableBase,
      data.shippingAddress.state,
      { organizationId },
    )
    const preCreditTotal = Math.max(
      0,
      subtotal - discount - loyaltyDiscount + shippingCost + taxAmount,
    )
    // Store credit covers the order after discounts, shipping and tax — the
    // same base the card checkout uses. It is debited atomically with the
    // order row below (lib/order-credit.ts); Zelle is due on the remainder.
    const creditToUse =
      userId && data.useStoreCredit && !locationId
        ? await plannedCreditUse(userId, preCreditTotal)
        : 0
    const total = preCreditTotal - creditToUse

    // Free BAC + syringes — auto-added as $0 line items on EVERY order for
    // active Plus/Premium members (no per-cycle limit; members only).
    // These two are no longer sold on the store (ARCHIVED: members find
    // supplies in the VIP clubhouse), but the member freebie still ships.
    // Only a DRAFT product is skipped.
    // The tier's LIVE benefit (lib/tier-benefits; Plus and Premium by default).
    const suppliesEligible =
      !!membership &&
      membership.status === 'ACTIVE' &&
      membership.tier !== 'NONE' &&
      (await getTierBenefits())[membership.tier].freeBacAndSyringes
    if (suppliesEligible) {
      const freebies = await prisma.product.findMany({
        where: {
          slug: { in: ['bacteriostatic-water', 'insulin-syringes'] },
          status: { in: ['ACTIVE', 'ARCHIVED'] },
        },
        select: { id: true, name: true, sku: true },
      })
      for (const f of freebies) {
        orderItems.push({
          productId: f.id,
          variantId: undefined,
          name: `${f.name} — member freebie`,
          sku: f.sku ?? undefined,
          price: 0,
          quantity: 1,
          total: 0,
        })
      }
    }

    const orderNumber = generateOrderNumber()

    const addressData = {
      name: data.shippingAddress.name,
      line1: data.shippingAddress.line1,
      line2: data.shippingAddress.line2,
      city: data.shippingAddress.city,
      state: data.shippingAddress.state,
      zip: data.shippingAddress.zip,
      country: data.shippingAddress.country,
    }
    const shippingAddress = savedAddress
      ? // A saved address the signed-in shopper picked (ownership checked above).
        savedAddress
      : userId && data.saveAddress
        ? // Logged-in: reuse a matching saved address or add it to their
          // address book (their first one becomes the default).
          ((await prisma.address.findFirst({
            where: { userId, line1: addressData.line1, zip: addressData.zip },
          })) ??
            (await prisma.address
              .create({
                data: {
                  userId,
                  ...addressData,
                  isDefault: (await prisma.address.count({ where: { userId } })) === 0,
                },
              })
              .catch(() => null)))
        : // Guest, or a signed-in shopper who chose not to save it: store the
          // shipping snapshot under the system guest user, so it ships but
          // never appears in an address book (a guest order itself stays
          // userId:null with the real email).
          await prisma.address
            .create({ data: { userId: await getOrCreateGuestUserId(), ...addressData } })
            .catch(() => null)

    // Pull the affiliate cookie (set by /r/<code>, /ref/<code>, or /api/affiliate/track)
    // and resolve it to an active Affiliate. Skipped for tenant/B2B traffic where
    // the location already owns the commission split.
    const affCode = req.cookies.get('aff_code')?.value
    let resolvedAffiliateId: string | null = null
    let resolvedAffiliateCode: string | null = null
    // An affiliate never earns on their own order (lib/affiliate-tracking.ts).
    const buyer = { userId, email: data.email }
    if (affCode && !locationId) {
      const aff = await resolveOrderAffiliate(affCode, buyer)
      if (aff) {
        resolvedAffiliateId = aff.id
        resolvedAffiliateCode = aff.code
      }
    }

    // Fallback attribution: no referral-link cookie, but the customer TYPED an
    // affiliate's code into the discount field (the common case — affiliates
    // share their code, not a link). Trim + uppercase so a stray space doesn't
    // silently drop the attribution. The code can double as a discount or not.
    if (!resolvedAffiliateId && !locationId && data.discountCode) {
      const aff = await resolveOrderAffiliate(data.discountCode, buyer)
      if (aff) {
        resolvedAffiliateId = aff.id
        resolvedAffiliateCode = aff.code
      }
    }

    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
      data: {
        orderNumber,
        userId,
        email: data.email,
        subtotal,
        discount,
        shipping: shippingCost,
        tax: taxAmount,
        total,
        // Canonical upper-case form, so uses-per-customer counts every use.
        discountCode: normalizeDiscountCode(data.discountCode),
        // A $0 order (fully covered by member credits) has nothing to Zelle:
        // it is paid by member credit and confirmed right below.
        paymentMethod: total <= 0 ? 'member-credit' : 'zelle',
        paymentStatus: 'UNPAID',
        status: 'PENDING',
        organizationId,
        locationId,
        clientId,
        salesChannel,
        shippingAddressId: shippingAddress?.id,
        affiliateId: resolvedAffiliateId,
        affiliateCode: resolvedAffiliateCode,
        loyaltyPointsUsed: loyaltyPointsToUse,
        storeCreditUsed: creditToUse,
        items: { create: orderItems },
      },
      })
      if (creditToUse > 0 && userId) {
        await spendCreditForOrder(tx, {
          userId,
          orderId: created.id,
          orderNumber: created.orderNumber,
          amountCents: creditToUse,
        })
      }
      // Points are burned in the same transaction, with a conditional
      // decrement: if a simultaneous order already spent them, this order is
      // refused (409) and rolled back instead of keeping a discount nobody
      // paid for. (Was a read-then-write after the order was committed, so
      // parallel orders each got the full points discount and the balance
      // went negative.)
      // This cycle's free-peptide credits, consumed atomically with the order.
      if (membership && peptideCreditsApplied > 0) {
        await consumePeptideCredits(tx, {
          membershipId: membership.id,
          applied: peptideCreditsApplied,
          creditsThisPeriod: membership.freePeptideCreditsThisPeriod,
        })
      }
      if (loyaltyPointsToUse > 0 && userId) {
        await redeemPointsInTx(tx, {
          userId,
          points: loyaltyPointsToUse,
          orderId: created.id,
        })
      }
      return created
    })

    // Mark this visitor's referral click(s) as converted so the affiliate's
    // dashboard "Converted" column reflects reality (was permanently "No",
    // making affiliates think tracking was broken). Best-effort, session-scoped.
    if (resolvedAffiliateId) {
      const clickSessionId = req.cookies.get('session_id')?.value
      if (clickSessionId) {
        prisma.affiliateClick
          .updateMany({
            where: { affiliateId: resolvedAffiliateId, sessionId: clickSessionId, converted: false },
            data: { converted: true },
          })
          .catch(() => {})
      }
    }

    // The discount-code use was already claimed atomically up-front (before the
    // discount was applied), so there's nothing to increment here. Clearing the
    // release tracker means the catch below won't roll it back now the order
    // exists.
    claimedDiscountCodeId = null

    // Clear server-side cart_items for this user so the abandoned-cart cron
    // doesn't pester them while they're still mid-Zelle-transfer. Best-effort
    // — failure here doesn't break the order.
    if (userId) {
      await prisma.cartItem
        .deleteMany({ where: { userId } })
        .catch((err) => console.error('[checkout-zelle] cart clear failed:', err))
    }

    const zelleConfig = await getZelleConfig()
    const customerName =
      data.shippingAddress.name || session?.user?.name || 'there'

    // Credits/membership can take the total to $0 — there's nothing to Zelle,
    // so send a plain order confirmation instead of payment instructions.
    const isFree = total <= 0
    // …and it is PAID now: the same pipeline an admin's "mark paid" runs
    // (fulfilment routing, stock, points as earned on $0, the ship alert).
    // It used to sit UNPAID looking like an unpaid Zelle order until someone
    // marked a $0 order paid by hand. The customer gets the order
    // confirmation below rather than a "payment received" email.
    let paid = false
    if (isFree) {
      const r = await confirmOrderPayment(order.id, {
        actor: null,
        paymentId: `member_credit_${order.orderNumber}`,
        source: 'checkout: $0 member credit',
        customerEmail: false,
      }).catch((err) => {
        console.error('[checkout-zelle] $0 order payment confirm failed:', err)
        return null
      })
      paid = !!r?.ok
    }

    const lineItems = orderItems.map((it) => ({
      name: it.name,
      quantity: it.quantity,
      price: it.price,
      total: it.total,
    }))
    void (async () => {
      try {
        if (isFree) {
          await notifyEmail({
            key: 'order.confirmation',
            dedupeKey: order.id,
            to: data.email,
            userId,
            content: () =>
              orderConfirmation({
                orderNumber: order.orderNumber,
                customerName,
                items: lineItems,
                subtotal,
                total,
                shippingAddress: data.shippingAddress,
              }),
          })
        } else {
          await notifyEmail({
            key: 'order.zelle_instructions',
            dedupeKey: order.id,
            to: data.email,
            userId,
            content: () =>
              zelleOrderInstructions({
                orderNumber: order.orderNumber,
                customerName,
                items: lineItems,
                subtotal,
                total,
                shippingAddress: data.shippingAddress,
                zelleEmail: zelleConfig.email,
                zelleDisplayName: zelleConfig.displayName,
                zellePhone: zelleConfig.phone,
                storeCreditUsed: creditToUse,
              }),
          })
        }

        // A paid $0 order already sent the admin its "Paid — ship" alert.
        if (!(isFree && paid)) await notifyAdmin({
          key: 'admin.order_new',
          dedupeKey: order.id,
          inapp: {
            type: 'ORDER_NEW',
            title: isFree
              ? `Free member order #${order.orderNumber} — ready to ship`
              : `New Zelle order #${order.orderNumber} — ${formatPrice(total)}`,
            body: `${customerName} · ${data.email} · ${orderItems.length} item${orderItems.length === 1 ? '' : 's'}${isFree ? ' · covered by credits' : ' · awaiting payment'}`,
            link: `/admin/orders/${order.id}`,
            entityType: 'Order',
            entityId: order.id,
          },
          email: () => {
            const alert = zelleOrderAdminAlert({
              orderNumber: order.orderNumber,
              orderId: order.id,
              customerName,
              customerEmail: data.email,
              total,
              itemCount: orderItems.length,
              items: lineItems,
              shippingAddress: data.shippingAddress,
            })
            return {
              ...alert,
              subject: isFree ? `[Free member order] #${order.orderNumber} — ready to ship` : alert.subject,
            }
          },
        })

        // Text the business owner — Zelle orders need a manual "mark paid";
        // free member orders just need shipping.
        void sendOwnerSms(
          isFree
            ? paid
              ? `Vitality: free member order ${order.orderNumber} from ${customerName} ($0 — covered by member credit, marked paid). Ready to ship.`
              : `Vitality: free member order ${order.orderNumber} from ${customerName} ($0 — covered by credits). Mark paid in admin to release shipping.`
            : `Vitality: new Zelle order ${order.orderNumber} — ${formatPrice(total)} from ${customerName}. Awaiting payment; mark paid in admin when funds land.`,
        )
      } catch (err) {
        console.error('[checkout-zelle] email send failed:', err)
      }
    })()

    return NextResponse.json({
      orderId: order.id,
      orderNumber: order.orderNumber,
      total: order.total,
      shipping: shippingCost,
      tax: taxAmount,
      storeCreditUsed: creditToUse,
      zelleEmail: zelleConfig.email,
      paymentMethod: isFree ? 'member-credit' : 'zelle',
      paymentStatus: paid ? 'PAID' : 'UNPAID',
    })
  } catch (error) {
    console.error('[checkout-zelle] error:', error)
    // We claimed a discount-code use before the order was created; since the
    // order failed, release it so an errored checkout doesn't burn a use.
    if (claimedDiscountCodeId) {
      await prisma.discountCode
        .updateMany({
          where: { id: claimedDiscountCodeId, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 } },
        })
        .catch((e) => console.error('[checkout-zelle] discount release failed:', e))
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0].message },
        { status: 400 },
      )
    }
    if (error instanceof DiscountCodeError || error instanceof UnorderableLineError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    if (
      error instanceof InsufficientCreditError ||
      error instanceof InsufficientPointsError ||
      error instanceof PeptideCreditsChangedError
    ) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Checkout failed' },
      { status: 500 },
    )
  }
}
