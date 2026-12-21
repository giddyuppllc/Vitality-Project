import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'

/** Customer refer-a-friend list for the owner (/admin/referrals). */
export const REFERRAL_STATUSES = ['PENDING', 'REWARDED', 'BLOCKED', 'NO_REWARD'] as const
export type AdminReferralStatus = (typeof REFERRAL_STATUSES)[number]
export const REFERRAL_PAGE_SIZE = 100

export function parseReferralStatus(raw: unknown): AdminReferralStatus | null {
  return REFERRAL_STATUSES.includes(raw as AdminReferralStatus) ? (raw as AdminReferralStatus) : null
}

export async function referralCounts() {
  const grouped = await prisma.customerReferral.groupBy({ by: ['status'], _count: { _all: true } })
  const by = Object.fromEntries(grouped.map((g) => [g.status, g._count._all])) as Record<string, number>
  const paid = await prisma.customerReferral.aggregate({
    where: { status: 'REWARDED' },
    _sum: { referrerRewardCents: true, friendRewardCents: true },
  })
  return {
    total: Object.values(by).reduce((a, b) => a + b, 0),
    PENDING: by.PENDING ?? 0,
    REWARDED: by.REWARDED ?? 0,
    BLOCKED: by.BLOCKED ?? 0,
    NO_REWARD: by.NO_REWARD ?? 0,
    creditCents: (paid._sum.referrerRewardCents ?? 0) + (paid._sum.friendRewardCents ?? 0),
  }
}

async function withPeople<T extends { referrerUserId: string; referredUserId: string; orderId: string | null }>(rows: T[]) {
  const ids = [...new Set(rows.flatMap((r) => [r.referrerUserId, r.referredUserId]))]
  const orderIds = rows.map((r) => r.orderId).filter((x): x is string => !!x)
  const [users, orders] = await Promise.all([
    ids.length ? prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, name: true } }) : [],
    orderIds.length ? prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true } }) : [],
  ])
  const u = new Map(users.map((x) => [x.id, x]))
  const o = new Map(orders.map((x) => [x.id, x.orderNumber]))
  return rows.map((r) => ({
    ...r,
    referrer: u.get(r.referrerUserId) ?? null,
    referred: u.get(r.referredUserId) ?? null,
    orderNumber: r.orderId ? (o.get(r.orderId) ?? null) : null,
  }))
}

export async function listReferrals(f: { status?: AdminReferralStatus | null; page?: number }) {
  const where = f.status ? { status: f.status } : {}
  const page = Math.max(1, f.page ?? 1)
  const [rows, matching] = await Promise.all([
    prisma.customerReferral.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * REFERRAL_PAGE_SIZE, take: REFERRAL_PAGE_SIZE }),
    prisma.customerReferral.count({ where }),
  ])
  return { rows: await withPeople(rows), matching, page, pages: Math.max(1, Math.ceil(matching / REFERRAL_PAGE_SIZE)) }
}

export async function referralsCsv(f: { status?: AdminReferralStatus | null }) {
  const rows = await withPeople(
    await prisma.customerReferral.findMany({ where: f.status ? { status: f.status } : {}, orderBy: { createdAt: 'desc' }, take: 50_000 }),
  )
  return toCsv(
    rows.map((r) => ({
      created: r.createdAt.toISOString(),
      status: r.status,
      reason: r.reason ?? '',
      code: r.code,
      referrer_email: r.referrer?.email ?? '',
      referrer_name: r.referrer?.name ?? '',
      friend_email: r.referred?.email ?? '',
      friend_name: r.referred?.name ?? '',
      first_order: r.orderNumber ?? '',
      referrer_reward: (r.referrerRewardCents / 100).toFixed(2),
      friend_reward: (r.friendRewardCents / 100).toFixed(2),
      rewarded_at: r.rewardedAt?.toISOString() ?? '',
    })),
    ['created', 'status', 'reason', 'code', 'referrer_email', 'referrer_name', 'friend_email', 'friend_name', 'first_order', 'referrer_reward', 'friend_reward', 'rewarded_at'],
  )
}
