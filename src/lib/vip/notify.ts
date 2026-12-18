import { prisma } from '@/lib/prisma'
import { blockedIdSet } from './blocks'
import { extractMentions } from './text'
import { memberWhere } from './members'

/**
 * In-app clubhouse notifications only — nothing here sends email or SMS
 * (the daily digest in lib/vip/mailer.ts reads these rows and honours each
 * member's email preferences). Failures are swallowed: a notification must
 * never fail the post/comment/follow/message that caused it.
 *
 * Nobody is notified about a member they blocked or who blocked them.
 */

type NotifyType = 'COMMENT' | 'REPLY' | 'MENTION'

interface Target {
  userId: string
  type: NotifyType
}

/**
 * Social notification types a member can switch off in Settings (in-app;
 * the daily digest email follows its own preference). Moderation notices and
 * report updates are account notices and can't be switched off.
 */
export const SOCIAL_NOTIFY_TYPES = ['LIKE', 'COMMENT', 'REPLY', 'MENTION', 'FOLLOW', 'MESSAGE'] as const
export type SocialNotifyType = (typeof SOCIAL_NOTIFY_TYPES)[number]

/** Social types the daily digest email includes. */
export const DIGEST_NOTIFY_TYPES = ['COMMENT', 'REPLY', 'MENTION', 'FOLLOW', 'MESSAGE'] as const

/**
 * Types the daily digest leaves out: likes stay in-app (batched there), and
 * moderation notices / report updates have their own email or none.
 */
export const DIGEST_EXCLUDED_TYPES = ['LIKE', 'MODERATION', 'REPORT_UPDATE'] as const

/**
 * Users who can actually open the clubhouse community: ACTIVE membership or
 * admin, not suspended, banned or paused (lib/vip/members.ts memberWhere).
 */
async function filterToMembers(userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set()
  const rows = await prisma.user.findMany({
    where: { AND: [memberWhere, { id: { in: userIds } }] },
    select: { id: true },
  })
  return new Set(rows.map((r) => r.id))
}

/**
 * Recipients who must NOT get a `type` notification from `actorId`: they
 * switched the type off, or they muted the actor.
 */
async function suppressed(recipientIds: string[], actorId: string | null, type: string): Promise<Set<string>> {
  if (!recipientIds.length) return new Set()
  const [off, mutes] = await Promise.all([
    prisma.vipProfile.findMany({
      where: { userId: { in: recipientIds }, notifyOff: { has: type } },
      select: { userId: true },
    }),
    actorId
      ? prisma.vipMute.findMany({ where: { muterId: { in: recipientIds }, mutedId: actorId }, select: { muterId: true } })
      : Promise.resolve([]),
  ])
  return new Set([...off.map((o) => o.userId), ...mutes.map((m) => m.muterId)])
}

export async function notifyForContent(args: {
  actorId: string
  body: string
  postId: string
  commentId?: string
  postAuthorId?: string // notify on a new comment on their post
  parentAuthorId?: string // notify on a reply to their comment
  /** Editing: @usernames already in the previous version (not notified again). */
  previousBody?: string
}): Promise<number> {
  try {
    const targets: Target[] = []
    if (args.parentAuthorId) targets.push({ userId: args.parentAuthorId, type: 'REPLY' })
    if (args.postAuthorId) targets.push({ userId: args.postAuthorId, type: 'COMMENT' })

    const before = new Set(args.previousBody ? extractMentions(args.previousBody) : [])
    const usernames = extractMentions(args.body).filter((u) => !before.has(u))
    if (usernames.length) {
      const mentioned = await prisma.user.findMany({
        where: { username: { in: usernames } },
        select: { id: true },
      })
      for (const m of mentioned) targets.push({ userId: m.id, type: 'MENTION' })
    }

    // One notification per recipient per action; never notify yourself.
    const seen = new Set<string>([args.actorId])
    const unique = targets.filter((t) => (seen.has(t.userId) ? false : (seen.add(t.userId), true)))
    const [allowed, blocked, ...off] = await Promise.all([
      filterToMembers(unique.map((t) => t.userId)),
      unique.length ? blockedIdSet(args.actorId) : Promise.resolve(new Set<string>()),
      ...(['COMMENT', 'REPLY', 'MENTION'] as const).map((type) =>
        suppressed(unique.filter((t) => t.type === type).map((t) => t.userId), args.actorId, type),
      ),
    ])
    const isOff = (t: Target) => suppressedType(t, off)
    const data = unique
      .filter((t) => allowed.has(t.userId) && !blocked.has(t.userId) && !isOff(t))
      .map((t) => ({
        userId: t.userId,
        type: t.type,
        actorId: args.actorId,
        postId: args.postId,
        commentId: args.commentId ?? null,
      }))
    if (data.length) await prisma.vipNotification.createMany({ data })
    return data.length
  } catch (err) {
    console.error('[vip/notify] failed:', err)
    return 0
  }
}

function suppressedType(t: Target, off: Set<string>[]): boolean {
  const i = (['COMMENT', 'REPLY', 'MENTION'] as const).indexOf(t.type)
  return i >= 0 && off[i].has(t.userId)
}

/** "X started following you" — at most one unread per follower. */
export async function notifyFollow(args: { actorId: string; userId: string }): Promise<boolean> {
  try {
    if ((await suppressed([args.userId], args.actorId, 'FOLLOW')).has(args.userId)) return false
    const dup = await prisma.vipNotification.findFirst({
      where: { userId: args.userId, type: 'FOLLOW', actorId: args.actorId, readAt: null },
      select: { id: true },
    })
    if (dup) return false
    await prisma.vipNotification.create({ data: { userId: args.userId, type: 'FOLLOW', actorId: args.actorId } })
    return true
  } catch (err) {
    console.error('[vip/notify] follow failed:', err)
    return false
  }
}

/**
 * "X sent you a message" — one unread notification per conversation per
 * recipient (a burst of messages is one line, not twenty). Reading the
 * conversation marks it read (lib/vip/messages.ts markRead).
 */
export async function notifyMessage(args: {
  actorId: string
  conversationId: string
  recipientIds: string[]
}): Promise<number> {
  try {
    const off = await suppressed(args.recipientIds, args.actorId, 'MESSAGE')
    const ids = args.recipientIds.filter((id) => id !== args.actorId && !off.has(id))
    if (!ids.length) return 0
    const existing = await prisma.vipNotification.findMany({
      where: { userId: { in: ids }, type: 'MESSAGE', conversationId: args.conversationId, readAt: null },
      select: { userId: true },
    })
    const have = new Set(existing.map((e) => e.userId))
    const data = ids
      .filter((id) => !have.has(id))
      .map((userId) => ({ userId, type: 'MESSAGE', actorId: args.actorId, conversationId: args.conversationId }))
    if (data.length) await prisma.vipNotification.createMany({ data })
    return data.length
  } catch (err) {
    console.error('[vip/notify] message failed:', err)
    return 0
  }
}

/**
 * "X liked your post / comment" — batched: one unread LIKE notification per
 * post (or comment) per recipient. A new like while it is unread moves it to
 * the top with the latest liker; the page shows "and N others" from the live
 * count. Never for your own content, from someone blocked either way or muted,
 * or when the recipient switched likes off.
 */
export async function notifyLike(args: {
  actorId: string
  recipientId: string
  postId: string
  commentId?: string | null
}): Promise<boolean> {
  try {
    if (args.actorId === args.recipientId) return false
    const [allowed, blocked, off] = await Promise.all([
      filterToMembers([args.recipientId]),
      blockedIdSet(args.actorId),
      suppressed([args.recipientId], args.actorId, 'LIKE'),
    ])
    if (!allowed.has(args.recipientId) || blocked.has(args.recipientId) || off.has(args.recipientId)) return false
    const where = {
      userId: args.recipientId,
      type: 'LIKE',
      readAt: null,
      postId: args.postId,
      commentId: args.commentId ?? null,
    }
    const existing = await prisma.vipNotification.findFirst({ where, select: { id: true } })
    if (existing) {
      await prisma.vipNotification.update({
        where: { id: existing.id },
        data: { actorId: args.actorId, createdAt: new Date() },
      })
      return false
    }
    await prisma.vipNotification.create({ data: { ...where, actorId: args.actorId } })
    return true
  } catch (err) {
    console.error('[vip/notify] like failed:', err)
    return false
  }
}

/**
 * Account notices (never switched off, never batched away): a moderation
 * decision about the member (type MODERATION → /notices) or an update on a
 * report they filed (type REPORT_UPDATE).
 */
export async function notifyAccount(args: {
  userId: string
  type: 'MODERATION' | 'REPORT_UPDATE'
  postId?: string | null
  commentId?: string | null
}): Promise<boolean> {
  try {
    await prisma.vipNotification.create({
      data: { userId: args.userId, type: args.type, postId: args.postId ?? null, commentId: args.commentId ?? null },
    })
    return true
  } catch (err) {
    console.error('[vip/notify] account notice failed:', err)
    return false
  }
}
