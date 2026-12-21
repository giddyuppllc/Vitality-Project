import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { notifyAdmin } from '@/lib/notify'
import { revokeOtherSessions } from '@/lib/account-sessions'
import { deleteCommunityData } from '@/lib/vip/account'
import type { VipViewer } from '@/lib/vip/access'

/**
 * "Download my data" and "Delete my account" for store customers.
 *
 * Deletion anonymises rather than erases: orders (and their items, amounts,
 * shipped-to address, refunds) are business records and stay. Everything
 * that identifies the person is scrubbed — see deleteAccount.
 */

export const TOMBSTONE_DOMAIN = 'deleted.invalid'
export const tombstoneEmail = (userId: string) => `deleted-${userId}@${TOMBSTONE_DOMAIN}`

/** "jane@example.com" → "j***@example.com" (for the owner's alert). */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!domain) return '***'
  return `${local.slice(0, 1)}***@${domain}`
}

/** Everything the store holds about this account, as plain JSON. */
export async function buildAccountExport(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      username: true,
      name: true,
      role: true,
      emailVerified: true,
      birthday: true,
      twoFAEnabled: true,
      createdAt: true,
      updatedAt: true,
    },
  })
  if (!user) return null

  const [
    addresses, orders, reviews, wishlist, cart, prefs, newsletter, loyalty, credit, membership,
    referralsMade, referredBy, giftCodes, tickets, affiliate, wholesale, sessions, vipProfile, vipPosts, vipComments,
  ] = await Promise.all([
    prisma.address.findMany({ where: { userId }, select: { name: true, line1: true, line2: true, city: true, state: true, zip: true, country: true, phone: true, isDefault: true } }),
    prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        orderNumber: true, email: true, status: true, paymentStatus: true, paymentMethod: true,
        subtotal: true, discount: true, shipping: true, tax: true, total: true, storeCreditUsed: true,
        loyaltyPointsUsed: true, loyaltyPointsEarned: true, discountCode: true, trackingNumber: true, trackingUrl: true,
        createdAt: true,
        items: { select: { name: true, sku: true, price: true, quantity: true, total: true } },
        shippingAddress: { select: { name: true, line1: true, line2: true, city: true, state: true, zip: true, country: true, phone: true } },
        refunds: { select: { amount: true, method: true, status: true, reason: true, createdAt: true } },
      },
    }),
    prisma.review.findMany({ where: { userId }, select: { rating: true, title: true, body: true, approved: true, createdAt: true, product: { select: { name: true, slug: true } } } }),
    prisma.wishlistItem.findMany({ where: { userId }, select: { createdAt: true, product: { select: { name: true, slug: true } } } }),
    prisma.cartItem.findMany({ where: { userId }, select: { quantity: true, createdAt: true, product: { select: { name: true, slug: true } } } }),
    prisma.communicationPreference.findUnique({ where: { userId }, select: { transactionalEmail: true, marketingEmail: true, sms: true, phoneContact: true, emailOptOuts: true, updatedAt: true } }),
    prisma.newsletterSubscriber.findUnique({ where: { email: user.email }, select: { email: true, name: true, source: true, confirmed: true, unsubscribed: true, createdAt: true } }),
    prisma.loyaltyAccount.findUnique({
      where: { userId },
      select: { tier: true, points: true, lifetimeSpend: true, createdAt: true, transactions: { orderBy: { createdAt: 'desc' }, select: { type: true, points: true, description: true, createdAt: true } } },
    }),
    prisma.storeCredit.findUnique({
      where: { userId },
      select: { balance: true, transactions: { orderBy: { createdAt: 'desc' }, select: { type: true, amount: true, description: true, createdAt: true } } },
    }),
    prisma.membership.findUnique({ where: { userId }, select: { tier: true, status: true, startedAt: true, paymentConfirmedAt: true, renewsAt: true, cancelledAt: true } }),
    prisma.customerReferral.findMany({ where: { referrerUserId: userId }, select: { status: true, createdAt: true, rewardedAt: true, referrerRewardCents: true } }),
    prisma.customerReferral.findUnique({ where: { referredUserId: userId }, select: { status: true, createdAt: true, rewardedAt: true, friendRewardCents: true } }),
    prisma.giftCode.findMany({ where: { redeemedByUserId: userId }, select: { code: true, amountCents: true, redeemedAt: true } }),
    prisma.supportTicket.findMany({
      where: { userId },
      select: { number: true, subject: true, status: true, createdAt: true, messages: { where: { internal: false }, orderBy: { createdAt: 'asc' }, select: { authorName: true, body: true, createdAt: true } } },
    }),
    prisma.affiliate.findUnique({ where: { userId }, select: { code: true, status: true, commissionRate: true, paypalEmail: true, totalEarned: true, totalPaid: true, createdAt: true } }),
    prisma.wholesaleAccount.findUnique({ where: { userId }, select: { businessName: true, contactName: true, email: true, phone: true, website: true, businessType: true, status: true, createdAt: true } }),
    prisma.accountSession.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100, select: { userAgent: true, ip: true, createdAt: true, lastSeenAt: true, revokedAt: true } }),
    prisma.vipProfile.findUnique({ where: { userId }, select: { displayName: true, bio: true, location: true, createdAt: true } }),
    prisma.vipPost.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' }, select: { body: true, imageUrl: true, createdAt: true } }),
    prisma.vipComment.findMany({ where: { authorId: userId, deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { body: true, createdAt: true } }),
  ])

  return {
    exportedAt: new Date().toISOString(),
    notes: 'Money amounts are in US cents. Loyalty amounts are points.',
    profile: user,
    addresses,
    orders,
    reviews,
    wishlist,
    cart,
    communicationPreferences: prefs,
    newsletter,
    loyalty,
    storeCredit: credit,
    membership,
    referrals: { made: referralsMade, referredBy },
    giftCodesRedeemed: giftCodes,
    supportTickets: tickets,
    affiliate,
    wholesale,
    signIns: sessions,
    clubhouse: vipProfile || vipPosts.length || vipComments.length ? { profile: vipProfile, posts: vipPosts, comments: vipComments } : null,
  }
}

export type DeleteResult = { ok: true; ordersKept: number } | { ok: false; error: string; status: number }

/**
 * Anonymise the account. Kept: orders (email replaced by the tombstone),
 * their shipped-to addresses (phone removed), refunds, store-credit and
 * loyalty ledgers, support tickets (unlinked by email). Removed / scrubbed:
 * name, email, username, password, two-step secret + recovery codes, every
 * sign-in session, reset/verify tokens, birthday, addresses not on an order,
 * wishlist, cart, communication + newsletter preferences, referral link,
 * clubhouse community content. The account can never sign in again.
 */
export async function deleteAccount(userId: string): Promise<DeleteResult> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, role: true } })
  if (!user || user.email.endsWith(`@${TOMBSTONE_DOMAIN}`)) return { ok: false, error: 'Account not found', status: 404 }
  if (user.role === 'ADMIN') {
    const others = await prisma.user.count({ where: { role: 'ADMIN', id: { not: userId } } })
    if (others === 0) {
      return { ok: false, error: 'This is the only admin account. Make someone else an admin before deleting it.', status: 409 }
    }
  }

  // Clubhouse community content first (its own rules: replies others built
  // on are blanked, not removed; photos deleted once unreferenced).
  const hasVip = await prisma.vipProfile.findUnique({ where: { userId }, select: { id: true } })
  if (hasVip) {
    await deleteCommunityData({ userId, suspended: false } as VipViewer).catch((err) => console.error('[account delete] clubhouse data:', err))
  }

  const tomb = tombstoneEmail(userId)
  const now = new Date()
  const ordersKept = await prisma.order.count({ where: { userId } })

  await prisma.$transaction([
    prisma.address.deleteMany({ where: { userId, orders: { none: {} } } }),
    prisma.address.updateMany({ where: { userId }, data: { phone: null } }),
    prisma.wishlistItem.deleteMany({ where: { userId } }),
    prisma.cartItem.deleteMany({ where: { userId } }),
    prisma.communicationPreference.deleteMany({ where: { userId } }),
    prisma.newsletterSubscriber.deleteMany({ where: { email: user.email } }),
    prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
    prisma.userTwoFactor.deleteMany({ where: { userId } }),
    prisma.customerReferralCode.deleteMany({ where: { userId } }),
    prisma.customerReferral.updateMany({
      where: { status: 'PENDING', OR: [{ referrerUserId: userId }, { referredUserId: userId }] },
      data: { status: 'NO_REWARD', reason: 'account_deleted' },
    }),
    prisma.session.deleteMany({ where: { userId } }),
    prisma.account.deleteMany({ where: { userId } }),
    prisma.membership.updateMany({ where: { userId, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED', cancelledAt: now } }),
    prisma.affiliate.updateMany({ where: { userId }, data: { status: 'SUSPENDED', paypalEmail: null, bankInfo: null } }),
    prisma.order.updateMany({ where: { userId }, data: { email: tomb } }),
    prisma.supportTicket.updateMany({ where: { userId }, data: { email: tomb } }),
    prisma.user.update({
      where: { id: userId },
      data: {
        email: tomb,
        name: null,
        username: null,
        passwordHash: null,
        image: null,
        emailVerified: null,
        verifyToken: null,
        resetToken: null,
        resetTokenExpiry: null,
        twoFASecret: null,
        twoFAEnabled: false,
        birthday: null,
        role: 'CUSTOMER',
      },
    }),
  ])
  await revokeOtherSessions(userId, null, 'account_deleted')

  await logAudit({ userId, action: 'account.delete', entityType: 'User', entityId: userId, metadata: { ordersKept } })
  await notifyAdmin({
    key: 'admin.account_deleted',
    dedupeKey: userId,
    inapp: {
      type: 'SYSTEM',
      title: `Account deleted: ${maskEmail(user.email)}`,
      body: `The customer deleted their account. Personal details were removed; ${ordersKept} ${ordersKept === 1 ? 'order was' : 'orders were'} kept for your records.`,
      link: `/admin/customers/${userId}`,
      entityType: 'User',
      entityId: userId,
    },
  })
  return { ok: true, ordersKept }
}
