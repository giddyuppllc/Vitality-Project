import { prisma } from '@/lib/prisma'
import { setProductStatus } from '@/lib/products'
import { getTierBenefit } from '@/lib/tier-benefits'
import { TIER_BENEFITS } from '@/lib/membership-tiers'
import { generateOrderNumber } from '@/lib/utils'
import { MEMBERSHIP_NOTE_PREFIX } from '@/lib/order-payment'

/**
 * Membership invoice Orders: the hidden Membership product, its per-tier
 * variant, and the invoice Order itself ("MEMBERSHIP:<membershipId>:<tier>" in
 * notes — the marker confirmOrderPayment routes to membership activation).
 * Shared by the Zelle signup (/api/membership/subscribe) and card billing
 * (lib/membership-card.ts), so both raise exactly the same invoice.
 */

export type PaidTierKey = 'CLUB' | 'PLUS' | 'PREMIUM'

export const TIER_SKUS: Record<PaidTierKey, string> = {
  CLUB: 'VP-MEM-CLUB',
  PLUS: 'VP-MEM-PLUS',
  PREMIUM: 'VP-MEM-PREMIUM',
}

export const MEMBERSHIP_PRODUCT_SLUG = 'vitality-membership'

export const membershipNote = (membershipId: string, tier: string) => `${MEMBERSHIP_NOTE_PREFIX}${membershipId}:${tier}`

// Ensure the hidden Membership product + the tier's variant exist.
// Idempotent — safe to call on every subscribe.
//
// Defense in depth: on 2026-05-18 this product was found at status=ACTIVE,
// leaking onto the public /products listing as a $25 card. Root cause was
// never identified (AuditLog had zero rows). To guarantee it can never
// reappear on the storefront, every call re-archives the product if it's
// somehow ACTIVE — via setProductStatus so the correction is itself
// audit-logged.
export async function ensureMembershipVariant(tier: PaidTierKey, planName: string) {
  const benefits = await getTierBenefit(tier)
  const product = await prisma.product.upsert({
    where: { slug: MEMBERSHIP_PRODUCT_SLUG },
    update: {},
    create: {
      slug: MEMBERSHIP_PRODUCT_SLUG,
      name: 'Vitality Membership',
      shortDesc: 'Monthly membership',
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
      source: 'membership invoice (auto-correct)',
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

/** Raise one unpaid membership invoice Order and make it the membership's pending invoice. */
export async function createMembershipInvoice(input: {
  membershipId: string
  userId: string
  email: string
  tier: PaidTierKey
  planName: string
  amountCents: number
  paymentMethod: 'zelle' | 'card'
}) {
  const { product, variant } = await ensureMembershipVariant(input.tier, input.planName)
  const order = await prisma.order.create({
    data: {
      orderNumber: generateOrderNumber(),
      userId: input.userId,
      email: input.email,
      subtotal: input.amountCents,
      total: input.amountCents,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'UNPAID',
      status: 'PENDING',
      notes: membershipNote(input.membershipId, input.tier),
      items: {
        create: [
          {
            productId: product.id,
            variantId: variant.id,
            name: `${input.planName} — Monthly Membership`,
            sku: variant.sku,
            price: input.amountCents,
            quantity: 1,
            total: input.amountCents,
          },
        ],
      },
    },
  })
  await prisma.membership.update({
    where: { id: input.membershipId },
    data: { pendingInvoiceOrderId: order.id },
  })
  return order
}
