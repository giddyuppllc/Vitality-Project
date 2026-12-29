import type { MembershipTier, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { tierAllows, type VipViewer } from './access'
import { blockedIdSet } from './blocks'

/**
 * Spaces as groups (vip_space_members, migration 016).
 *
 *  • OPEN spaces (the default): anyone can read and post; joining adds the
 *    space to "Your spaces" and the member list.
 *  • PRIVATE spaces: posts are seen only by ACTIVE members and the team —
 *    everywhere (feeds, threads, search, saved posts, shares, reactions,
 *    comments, polls, reports). Joining is a request a moderator approves.
 *  • MODERATORs are appointed by the team; they approve or decline requests,
 *    remove members, and hide / restore posts in their space (logged as
 *    moderation like any team action). adminOnly spaces still take posts
 *    from the team only.
 *  • LEVEL-GATED spaces (vip_spaces.minTier, migration 021): only members
 *    at that level or above (and the team) see the posts, join or post —
 *    the same "not visible" rule as a private space, everywhere. Members
 *    below the level see the space's name and the level it opens at.
 */

export type SpaceVisibility = 'OPEN' | 'PRIVATE'
export type SpaceRole = 'MEMBER' | 'MODERATOR'

export const visibilityOf = (v: string | null | undefined): SpaceVisibility => (v === 'PRIVATE' ? 'PRIVATE' : 'OPEN')

/** Who is asking: the team sees every space; members by membership and level. */
export type SpaceViewer = Pick<VipViewer, 'userId' | 'isAdmin' | 'accessTier'>

/** Does the viewer's level open a space with this minimum level? (null = every level) */
export function tierOpensSpace(viewer: Pick<VipViewer, 'isAdmin' | 'accessTier'>, minTier: MembershipTier | null | undefined): boolean {
  return viewer.isAdmin || !minTier || tierAllows(viewer.accessTier, minTier)
}

/** Ids of spaces the viewer may NOT see: private ones they are not in, and ones above their level (empty for the team). */
export async function hiddenSpaceIds(viewer: SpaceViewer): Promise<string[]> {
  if (viewer.isAdmin) return []
  const rows = await prisma.vipSpace.findMany({
    where: {
      OR: [
        { visibility: 'PRIVATE', NOT: { members: { some: { userId: viewer.userId, status: 'ACTIVE' } } } },
        { minTier: { not: null } },
      ],
    },
    select: { id: true, visibility: true, minTier: true, members: { where: { userId: viewer.userId, status: 'ACTIVE' }, select: { id: true } } },
  })
  return rows
    .filter((r) => !tierOpensSpace(viewer, r.minTier) || (visibilityOf(r.visibility) === 'PRIVATE' && r.members.length === 0))
    .map((r) => r.id)
}

/** A post filter: not in a private space the viewer can't see. */
export function visiblePostWhere(hidden: string[]): Prisma.VipPostWhereInput {
  return hidden.length ? { OR: [{ spaceId: null }, { spaceId: { notIn: hidden } }] } : {}
}

/** Can the viewer see posts in this space? (null space = always) */
export async function canSeeSpace(viewer: SpaceViewer, spaceId: string | null | undefined): Promise<boolean> {
  if (!spaceId || viewer.isAdmin) return true
  const s = await prisma.vipSpace.findUnique({
    where: { id: spaceId },
    select: { visibility: true, minTier: true, members: { where: { userId: viewer.userId, status: 'ACTIVE' }, select: { id: true } } },
  })
  if (!s) return true
  if (!tierOpensSpace(viewer, s.minTier)) return false
  return visibilityOf(s.visibility) === 'OPEN' || s.members.length > 0
}

export async function isSpaceModerator(viewer: Pick<VipViewer, 'userId' | 'isAdmin'>, spaceId: string): Promise<boolean> {
  if (viewer.isAdmin) return true
  const m = await prisma.vipSpaceMember.findUnique({ where: { spaceId_userId: { spaceId, userId: viewer.userId } }, select: { role: true, status: true } })
  return m?.role === 'MODERATOR' && m.status === 'ACTIVE'
}

export interface SpaceCard {
  id: string
  slug: string
  name: string
  description: string | null
  adminOnly: boolean
  visibility: SpaceVisibility
  memberCount: number
  /** null = not a member; PENDING = asked to join. */
  myStatus: 'ACTIVE' | 'PENDING' | null
  myRole: SpaceRole | null
  pendingCount: number
  /** Lowest level that opens the space (null = every level). */
  minTier: MembershipTier | null
  /** The viewer's level is below minTier: they see the name and the level, nothing else. */
  tierLocked: boolean
}

/** Every space with the viewer's standing; three queries. */
export async function listSpaceCards(viewer: SpaceViewer): Promise<SpaceCard[]> {
  const spaces = await prisma.vipSpace.findMany({
    where: { archived: false },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, slug: true, name: true, description: true, adminOnly: true, visibility: true, minTier: true },
  })
  if (!spaces.length) return []
  const ids = spaces.map((s) => s.id)
  const [counts, mine] = await Promise.all([
    prisma.vipSpaceMember.groupBy({ by: ['spaceId', 'status'], where: { spaceId: { in: ids } }, _count: { _all: true } }),
    prisma.vipSpaceMember.findMany({ where: { spaceId: { in: ids }, userId: viewer.userId }, select: { spaceId: true, status: true, role: true } }),
  ])
  const mineBy = new Map(mine.map((m) => [m.spaceId, m]))
  return spaces.map((s) => {
    const me = mineBy.get(s.id)
    const isMod = viewer.isAdmin || (me?.role === 'MODERATOR' && me.status === 'ACTIVE')
    return {
      ...s,
      visibility: visibilityOf(s.visibility),
      memberCount: counts.find((c) => c.spaceId === s.id && c.status === 'ACTIVE')?._count._all ?? 0,
      myStatus: me ? (me.status === 'PENDING' ? 'PENDING' : 'ACTIVE') : null,
      myRole: me && me.status === 'ACTIVE' ? (me.role === 'MODERATOR' ? 'MODERATOR' : 'MEMBER') : null,
      pendingCount: isMod ? (counts.find((c) => c.spaceId === s.id && c.status === 'PENDING')?._count._all ?? 0) : 0,
      minTier: s.minTier ?? null,
      tierLocked: !tierOpensSpace(viewer, s.minTier),
    }
  })
}

export async function getSpaceCard(viewer: SpaceViewer, slug: string): Promise<SpaceCard | null> {
  return (await listSpaceCards(viewer)).find((s) => s.slug === slug) ?? null
}

export interface SpaceMemberRow {
  userId: string
  displayName: string
  avatarUrl: string | null
  role: SpaceRole
  status: 'ACTIVE' | 'PENDING'
  since: string
}

/** Members (and, for moderators, pending requests) of one space. Blocked members are left out. */
export async function spaceMembers(viewer: Pick<VipViewer, 'userId' | 'isAdmin'>, spaceId: string, opts: { pending?: boolean; take?: number } = {}): Promise<SpaceMemberRow[]> {
  const blocked = await blockedIdSet(viewer.userId)
  const rows = await prisma.vipSpaceMember.findMany({
    where: { spaceId, status: opts.pending ? 'PENDING' : 'ACTIVE', ...(blocked.size ? { userId: { notIn: [...blocked] } } : {}) },
    orderBy: [{ role: 'desc' }, { createdAt: 'asc' }],
    take: Math.min(opts.take ?? 200, 500),
  })
  if (!rows.length) return []
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) }, NOT: { vipProfile: { deactivatedAt: { not: null } } } },
    select: { id: true, name: true, username: true, vipProfile: { select: { displayName: true, avatarUrl: true } } },
  })
  const by = new Map(users.map((u) => [u.id, u]))
  return rows
    .filter((r) => by.has(r.userId))
    .map((r) => {
      const u = by.get(r.userId)!
      return {
        userId: r.userId,
        displayName: u.vipProfile?.displayName || u.name || u.username || 'Member',
        avatarUrl: u.vipProfile?.avatarUrl ?? null,
        role: r.role === 'MODERATOR' ? 'MODERATOR' : 'MEMBER',
        status: r.status === 'PENDING' ? 'PENDING' : 'ACTIVE',
        since: r.createdAt.toISOString(),
      }
    })
}

export type SpaceAction = 'join' | 'leave' | 'approve' | 'decline' | 'remove' | 'promote' | 'demote'
export type SpaceResult = { ok: true; status: 'ACTIVE' | 'PENDING' | null; role?: SpaceRole | null } | { ok: false; status: number; error: string }

async function notifyModerators(space: { id: string; slug: string; name: string }, requesterName: string, requestId: string) {
  const mods = await prisma.vipSpaceMember.findMany({ where: { spaceId: space.id, role: 'MODERATOR', status: 'ACTIVE' }, select: { userId: true } })
  const admins = await prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } })
  const ids = [...new Set([...mods.map((m) => m.userId), ...admins.map((a) => a.id)])]
  const { notify } = await import('./notification-center')
  for (const userId of ids) {
    await notify({
      type: 'space.join_request',
      userId,
      scope: requestId,
      inApp: { title: `${requesterName} asked to join ${space.name}`, body: 'Approve or decline on the space page.', href: `/spaces/${space.slug}` },
    })
  }
}

/**
 * Join / leave (the viewer), or approve / decline / remove (moderators and
 * the team), or promote / demote a moderator (the team only).
 */
export async function spaceAction(viewer: VipViewer, slug: string, action: SpaceAction, targetUserId?: string | null): Promise<SpaceResult> {
  const space = await prisma.vipSpace.findUnique({ where: { slug }, select: { id: true, slug: true, name: true, visibility: true, archived: true, minTier: true } })
  if (!space || space.archived) return { ok: false, status: 404, error: 'Not found' }
  const vis = visibilityOf(space.visibility)
  // Above the viewer's level: nothing to join (leaving is always allowed —
  // a member who moved down a level can tidy up "Your spaces").
  if (action === 'join' && !tierOpensSpace(viewer, space.minTier)) {
    return { ok: false, status: 403, error: 'This space opens at a higher membership level.' }
  }

  if (action === 'join') {
    const existing = await prisma.vipSpaceMember.findUnique({ where: { spaceId_userId: { spaceId: space.id, userId: viewer.userId } } })
    if (existing) return { ok: true, status: existing.status === 'PENDING' ? 'PENDING' : 'ACTIVE' }
    const status = vis === 'PRIVATE' && !viewer.isAdmin ? 'PENDING' : 'ACTIVE'
    let rowId: string | null = null
    try {
      rowId = (await prisma.vipSpaceMember.create({ data: { spaceId: space.id, userId: viewer.userId, status }, select: { id: true } })).id
    } catch {
      // double click: the unique (space, member) row already exists
    }
    if (status === 'PENDING' && rowId) await notifyModerators(space, viewer.displayName, rowId)
    return { ok: true, status }
  }
  if (action === 'leave') {
    await prisma.vipSpaceMember.deleteMany({ where: { spaceId: space.id, userId: viewer.userId } })
    return { ok: true, status: null }
  }

  if (!targetUserId) return { ok: false, status: 400, error: 'Choose a member' }
  if (action === 'promote' || action === 'demote') {
    if (!viewer.isAdmin) return { ok: false, status: 403, error: 'Only the team appoints moderators.' }
    const m = await prisma.vipSpaceMember.findUnique({ where: { spaceId_userId: { spaceId: space.id, userId: targetUserId } } })
    if (!m || m.status !== 'ACTIVE') return { ok: false, status: 404, error: 'They need to be a member of the space first.' }
    const role = action === 'promote' ? 'MODERATOR' : 'MEMBER'
    await prisma.vipSpaceMember.update({ where: { id: m.id }, data: { role } })
    await logAudit({ userId: viewer.userId, action: `vip.space.${action}`, entityType: 'VipSpace', entityId: space.id, metadata: { memberUserId: targetUserId } })
    return { ok: true, status: 'ACTIVE', role }
  }
  if (!(await isSpaceModerator(viewer, space.id))) return { ok: false, status: 403, error: 'Only this space’s moderators can do that.' }
  const m = await prisma.vipSpaceMember.findUnique({ where: { spaceId_userId: { spaceId: space.id, userId: targetUserId } } })
  if (!m) return { ok: false, status: 404, error: 'Not found' }
  if (action === 'approve') {
    if (m.status !== 'PENDING') return { ok: true, status: 'ACTIVE' }
    await prisma.vipSpaceMember.update({ where: { id: m.id }, data: { status: 'ACTIVE' } })
    const { notify } = await import('./notification-center')
    await notify({
      type: 'space.request_approved',
      userId: targetUserId,
      scope: `${space.id}:${m.id}`,
      inApp: { title: `You’re in: ${space.name}`, body: 'Your request to join was approved.', href: `/feed?space=${encodeURIComponent(space.slug)}` },
    })
    await logAudit({ userId: viewer.userId, action: 'vip.space.approve', entityType: 'VipSpace', entityId: space.id, metadata: { memberUserId: targetUserId } })
    return { ok: true, status: 'ACTIVE' }
  }
  // decline / remove: a moderator can't remove another moderator (the team can).
  if (m.role === 'MODERATOR' && !viewer.isAdmin) return { ok: false, status: 403, error: 'Only the team can remove a moderator.' }
  await prisma.vipSpaceMember.delete({ where: { id: m.id } })
  await logAudit({ userId: viewer.userId, action: `vip.space.${action}`, entityType: 'VipSpace', entityId: space.id, metadata: { memberUserId: targetUserId } })
  return { ok: true, status: null }
}

/** A space moderator hides or restores a post in their own space (silent, like the team's hide). */
export async function moderateSpacePost(viewer: VipViewer, postId: string, action: 'hide' | 'restore'): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const post = await prisma.vipPost.findUnique({ where: { id: postId }, select: { spaceId: true, authorId: true, hiddenAt: true, author: { select: { role: true } } } })
  if (!post?.spaceId) return { ok: false, status: 404, error: 'Not found' }
  if (!(await isSpaceModerator(viewer, post.spaceId))) return { ok: false, status: 403, error: 'Only this space’s moderators can do that.' }
  if (post.author.role === 'ADMIN' && !viewer.isAdmin) return { ok: false, status: 403, error: 'Team posts are handled by the team.' }
  // Imported lazily: moderation → … → feed → spaces would otherwise be a cycle.
  const { applyModeration } = await import('./moderation')
  const r = await applyModeration(viewer.userId, { action: action === 'hide' ? 'hide_post' : 'restore_post', postId, reason: 'Hidden by a space moderator' })
  if (!r.ok) return { ok: false, status: r.status ?? 400, error: r.error ?? 'Failed' }
  return { ok: true }
}
