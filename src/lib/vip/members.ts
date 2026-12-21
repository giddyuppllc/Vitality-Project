import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { authorSelect, toAuthor, type AuthorView } from './feed'
import { presenceOf, type Presence } from './presence'

/**
 * Member directory + profile read models. Only people who can open the
 * clubhouse are listed (ACTIVE paid membership, or the admin team), minus
 * anyone suspended from the community. Profiles are members-only: callers
 * gate with requireVipPage/requireVipApi — there are no public profiles.
 */

export const memberWhere: Prisma.UserWhereInput = {
  OR: [{ role: 'ADMIN' }, { membership: { status: 'ACTIVE', tier: { not: 'NONE' } } }],
  // Suspended or banned (suspendedAt is set for both) or paused by the member.
  NOT: { vipProfile: { OR: [{ suspendedAt: { not: null } }, { deactivatedAt: { not: null } }] } },
}

export interface MemberCard extends AuthorView {
  bio: string | null
  joinedAt: string | null
}

export const cardSelect = {
  ...authorSelect,
  createdAt: true,
  vipProfile: { select: { displayName: true, avatarUrl: true, bio: true } },
  membership: { select: { tier: true, status: true, startedAt: true, paymentConfirmedAt: true } },
} satisfies Prisma.UserSelect

export type CardRow = Prisma.UserGetPayload<{ select: typeof cardSelect }>

export function toCard(u: CardRow): MemberCard {
  const joined = u.membership?.paymentConfirmedAt ?? u.membership?.startedAt ?? null
  return {
    ...toAuthor(u),
    bio: u.vipProfile?.bio ?? null,
    joinedAt: joined ? joined.toISOString() : null,
  }
}

export type DirectorySort = 'newest' | 'name' | 'active'
export type DirectoryFilter = 'all' | 'active' | 'new'

/**
 * Directory / member search: name, display name, username, or an interest
 * tag ("sleep" or "#sleep"). `excludeIds` drops members blocked either way.
 * Filters: level (tier), "active" (seen in the last 7 days and not hiding
 * it), "new" (joined in the last 30 days). Sort: newest, name, most recently
 * active (members hiding their activity sort as if never seen).
 */
export async function listMembers(
  q: string | null | undefined,
  opts: {
    excludeIds?: Iterable<string>
    take?: number
    tier?: 'CLUB' | 'PLUS' | 'PREMIUM' | null
    filter?: DirectoryFilter
    sort?: DirectorySort
    /** Attach presence (only when the viewer shares their own). */
    withPresence?: boolean
  } = {},
): Promise<Array<MemberCard & { presence?: Presence }>> {
  const term = q?.trim().replace(/^@/, '').slice(0, 60)
  const tag = term?.replace(/^#+/, '').toLowerCase()
  const exclude = [...(opts.excludeIds ?? [])]
  const and: Prisma.UserWhereInput[] = [memberWhere]
  if (exclude.length) and.push({ id: { notIn: exclude } })
  if (term) {
    and.push({
      OR: [
        { name: { contains: term, mode: 'insensitive' } },
        { username: { contains: term, mode: 'insensitive' } },
        { vipProfile: { displayName: { contains: term, mode: 'insensitive' } } },
        ...(tag ? [{ vipInterests: { some: { tag: { contains: tag } } } }] : []),
      ],
    })
  }
  if (opts.tier) and.push({ membership: { tier: opts.tier, status: 'ACTIVE' } })
  const now = Date.now()
  if (opts.filter === 'active') and.push({ vipProfile: { hideActivity: false, lastActiveAt: { gte: new Date(now - 7 * 86400e3) } } })
  if (opts.filter === 'new') {
    const since = new Date(now - 30 * 86400e3)
    and.push({ OR: [{ membership: { paymentConfirmedAt: { gte: since } } }, { membership: { paymentConfirmedAt: null, startedAt: { gte: since } } }] })
  }
  const orderBy: Prisma.UserOrderByWithRelationInput[] =
    opts.sort === 'name'
      ? [{ vipProfile: { displayName: { sort: 'asc', nulls: 'last' } } }, { name: 'asc' }]
      : opts.sort === 'active'
        ? [{ vipProfile: { lastActiveAt: { sort: 'desc', nulls: 'last' } } }, { createdAt: 'desc' }]
        : opts.sort === 'newest'
          ? [{ createdAt: 'desc' }]
          : [{ createdAt: 'asc' }]
  const rows = await prisma.user.findMany({
    where: { AND: and },
    select: { ...cardSelect, vipProfile: { select: { displayName: true, avatarUrl: true, bio: true, lastActiveAt: true, hideActivity: true } } },
    orderBy,
    take: Math.min(opts.take ?? 200, 200),
  })
  return rows.map((u) => ({
    ...toCard(u),
    ...(opts.withPresence ? { presence: presenceOf(u.vipProfile?.lastActiveAt, !!u.vipProfile?.hideActivity) } : {}),
  }))
}

/** `idOrHandle` is a user id, or "@username" (how @mentions link). */
export async function getMemberCard(idOrHandle: string): Promise<MemberCard | null> {
  const decoded = decodeURIComponent(idOrHandle)
  const where: Prisma.UserWhereInput = decoded.startsWith('@')
    ? { AND: [memberWhere, { username: decoded.slice(1).toLowerCase() }] }
    : { AND: [memberWhere, { id: decoded }] }
  const u = await prisma.user.findFirst({ where, select: cardSelect })
  return u ? toCard(u) : null
}
