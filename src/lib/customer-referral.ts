import { randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { getSiteConfig } from '@/lib/site-settings'
import { grantStoreCreditTx } from '@/lib/store-credit'
import { isTrainingInvoice } from '@/lib/vip/training-invoice'

/**
 * Customer refer-a-friend (store credit, two-sided).
 *
 * Separate from the affiliate programme (cookie + cash commission) and from
 * the clubhouse's member-gets-member VipReferral (points on a membership).
 *
 *  - Every signed-in customer has a personal code; their link is
 *    /invite/<code>, which remembers the code in a cookie for 30 days.
 *  - Creating an account with that cookie records a CustomerReferral (one per
 *    new account; never yourself; same mailbox — e.g. a +alias — is BLOCKED).
 *  - When that friend's FIRST paid store order is marked paid (not a
 *    membership/training invoice, not wholesale), both sides get store credit
 *    once — the amounts set in Admin → Settings → Refer a Friend. With both at
 *    0 the programme is off: links do nothing and the UI is hidden.
 */

export const REFERRAL_COOKIE = 'vp_friend_ref'
export const REFERRAL_COOKIE_MAX_AGE_S = 30 * 24 * 60 * 60
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export type ReferralStatus = 'PENDING' | 'REWARDED' | 'BLOCKED' | 'NO_REWARD'

function newCode(): string {
  return [...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join('')
}

export function normalizeReferralCode(raw: string | null | undefined): string | null {
  const c = (raw ?? '').trim().toUpperCase()
  return /^[A-Z0-9]{6,16}$/.test(c) ? c : null
}

/** One mailbox → one key: lower-case, "+tag" dropped, Gmail dots ignored. */
export function mailboxKey(email: string): string {
  const [local0, domain0] = email.trim().toLowerCase().split('@')
  if (!domain0) return email.trim().toLowerCase()
  const domain = domain0 === 'googlemail.com' ? 'gmail.com' : domain0
  let local = local0.split('+')[0]
  if (domain === 'gmail.com') local = local.replace(/\./g, '')
  return `${local}@${domain}`
}

export async function getOrCreateReferralCode(userId: string): Promise<string> {
  const existing = await prisma.customerReferralCode.findUnique({ where: { userId } })
  if (existing) return existing.code
  for (let i = 0; i < 5; i++) {
    try {
      const row = await prisma.customerReferralCode.create({ data: { userId, code: newCode() } })
      return row.code
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e
      const again = await prisma.customerReferralCode.findUnique({ where: { userId } })
      if (again) return again.code
    }
  }
  throw new Error('Could not allocate a referral code')
}

export function referralUrl(code: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global').replace(/\/$/, '')
  return `${base}/invite/${code}`
}

/** Called right after a new account is created. Never throws. */
export async function recordCustomerReferral(referredUserId: string, rawCode: string | null | undefined): Promise<'recorded' | 'blocked' | 'ignored'> {
  try {
    const code = normalizeReferralCode(rawCode)
    if (!code) return 'ignored'
    if (!(await getSiteConfig()).referral.enabled) return 'ignored'
    const owner = await prisma.customerReferralCode.findUnique({ where: { code } })
    if (!owner || owner.userId === referredUserId) return 'ignored'
    const [referrer, referred] = await Promise.all([
      prisma.user.findUnique({ where: { id: owner.userId }, select: { email: true, passwordHash: true } }),
      prisma.user.findUnique({ where: { id: referredUserId }, select: { email: true } }),
    ])
    if (!referrer || !referred || isTombstoneEmail(referrer.email)) return 'ignored'
    const sameMailbox = mailboxKey(referrer.email) === mailboxKey(referred.email)
    await prisma.customerReferral.create({
      data: {
        referrerUserId: owner.userId,
        referredUserId,
        code,
        status: sameMailbox ? 'BLOCKED' : 'PENDING',
        reason: sameMailbox ? 'same_email' : null,
      },
    })
    return sameMailbox ? 'blocked' : 'recorded'
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) console.error('[referral] record failed:', e)
    return 'ignored'
  }
}

/** Tombstone address given to deleted accounts (lib/account-privacy.ts). */
export function isTombstoneEmail(email: string): boolean {
  return email.endsWith('@deleted.invalid')
}

/**
 * From the paid-order pipeline. Exactly once per referred person: the PENDING
 * row is claimed with a conditional update inside the same transaction that
 * moves the credit.
 */
export async function awardCustomerReferral(orderId: string): Promise<{ awarded: boolean; reason?: string }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, orderNumber: true, userId: true, paymentStatus: true, notes: true, salesChannel: true },
  })
  if (!order?.userId || order.paymentStatus !== 'PAID') return { awarded: false, reason: 'not_paid' }
  if (order.notes?.startsWith('MEMBERSHIP:') || isTrainingInvoice(order.notes) || order.salesChannel === 'WHOLESALE') {
    return { awarded: false, reason: 'not_store_order' }
  }
  const ref = await prisma.customerReferral.findUnique({ where: { referredUserId: order.userId } })
  if (!ref || ref.status !== 'PENDING') return { awarded: false, reason: 'no_pending_referral' }
  if (ref.referrerUserId === ref.referredUserId) return { awarded: false, reason: 'self' }

  const { referral } = await getSiteConfig()
  if (!referral.enabled) {
    // The friend's first paid order happened while the programme was off.
    await prisma.customerReferral.updateMany({
      where: { id: ref.id, status: 'PENDING' },
      data: { status: 'NO_REWARD', reason: 'programme_off', orderId: order.id },
    })
    return { awarded: false, reason: 'programme_off' }
  }

  const done = await prisma.$transaction(async (tx) => {
    const claim = await tx.customerReferral.updateMany({
      where: { id: ref.id, status: 'PENDING' },
      data: {
        status: 'REWARDED',
        orderId: order.id,
        rewardedAt: new Date(),
        referrerRewardCents: referral.referrerCents,
        friendRewardCents: referral.friendCents,
      },
    })
    if (claim.count !== 1) return false
    await grantStoreCreditTx(tx, {
      userId: ref.referrerUserId,
      amount: referral.referrerCents,
      type: 'REFERRAL_BONUS',
      description: 'A friend you referred placed their first order',
      orderId: order.id,
    })
    await grantStoreCreditTx(tx, {
      userId: ref.referredUserId,
      amount: referral.friendCents,
      type: 'REFERRAL_BONUS',
      description: 'Welcome credit — you were referred by a friend',
      orderId: order.id,
    })
    return true
  })
  if (!done) return { awarded: false, reason: 'already_claimed' }
  await logAudit({
    action: 'referral.reward',
    entityType: 'CustomerReferral',
    entityId: ref.id,
    metadata: { orderId: order.id, referrerUserId: ref.referrerUserId, referredUserId: ref.referredUserId, referrerCents: referral.referrerCents, friendCents: referral.friendCents },
  })
  return { awarded: true }
}

/** "Jane D." — enough for a customer to recognise a friend, nothing more. */
export function friendLabel(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'A friend'
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0]
}

export async function myReferrals(userId: string) {
  const rows = await prisma.customerReferral.findMany({
    where: { referrerUserId: userId },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  const users = rows.length
    ? await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.referredUserId) } }, select: { id: true, name: true } })
    : []
  const names = new Map(users.map((u) => [u.id, u.name]))
  return rows.map((r) => ({
    id: r.id,
    friend: friendLabel(names.get(r.referredUserId)),
    status: r.status as ReferralStatus,
    createdAt: r.createdAt,
    rewardedAt: r.rewardedAt,
    rewardCents: r.status === 'REWARDED' ? r.referrerRewardCents : 0,
  }))
}
