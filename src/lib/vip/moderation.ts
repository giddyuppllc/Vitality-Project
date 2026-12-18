import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { createAdminNotification } from '@/lib/notifications'
import type { ComplianceCategory } from '@/lib/community-compliance'
import { notifyAccount } from './notify'
import { sendVipEmail } from './mailer'
import { moderationNoticeEmail, type NoticeKind } from './social-emails'

/**
 * Community moderation (docs/VIP_SOCIAL.md "Moderation workflow").
 *
 * One function, applyModeration(), performs every team action. Two routes
 * call it: /api/admin/vip/moderation (the queue on .global) and
 * /api/vip/moderation (the moderator menu inside the clubhouse, admins only).
 *
 * Every action is audit-logged. Every action that affects a member (warning,
 * removal, suspension, ban, lift, appeal decision) is recorded as a
 * VipModerationAction — the member's notice — and the member is told in the
 * app (/notices) and by email straight away. Members may appeal a decision
 * once; reversing an appeal undoes the decision.
 */

export const REPORT_CATEGORIES = ['SPAM', 'SELLING', 'USE_ADVICE', 'MEDICAL_CLAIM', 'HARASSMENT', 'PRIVACY', 'OTHER'] as const
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  SPAM: 'Spam or self-promotion',
  SELLING: 'Buying, selling or prices',
  USE_ADVICE: 'Amounts, schedules or how-to-use details',
  MEDICAL_CLAIM: 'Health claims or medical advice',
  HARASSMENT: 'Harassment or hate',
  PRIVACY: 'Sharing private information',
  OTHER: 'Something else',
}

/** Kinds of notice the member sees, and whether each can be appealed. */
export const NOTICE_APPEALABLE: Record<string, boolean> = {
  WARN: true,
  REMOVE_POST: true,
  REMOVE_COMMENT: true,
  SUSPEND: true,
  BAN: true,
  LIFT: false,
  UNBAN: false,
}

const MAX_SUSPEND_DAYS = 365

const reason = z.string().trim().max(1000)
const id = z.string().max(64)

export const moderationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.enum(['hide_post', 'restore_post', 'pin_post', 'unpin_post', 'announce_post', 'unannounce_post']),
    postId: id,
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({ action: z.enum(['hide_comment', 'restore_comment']), commentId: id }),
  z.object({
    action: z.enum(['resolve_report', 'dismiss_report']),
    reportId: id,
    resolution: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal('suspend_member'),
    userId: id,
    /** Internal note (kept from the first version of this API). */
    reason: z.string().trim().max(500).optional(),
    /** What the member is told. */
    notice: reason.optional(),
    /** 1–365; omitted = until lifted. */
    days: z.number().int().min(1).max(MAX_SUSPEND_DAYS).optional(),
    reportId: id.optional(),
  }),
  z.object({ action: z.literal('unsuspend_member'), userId: id, reason: z.string().trim().max(500).optional() }),
  // ── Actions with a member notice ──────────────────────────────────────────
  z.object({ action: z.literal('remove_post'), postId: id, notice: reason.min(3), note: reason.optional(), reportId: id.optional() }),
  z.object({ action: z.literal('remove_comment'), commentId: id, notice: reason.min(3), note: reason.optional(), reportId: id.optional() }),
  z.object({ action: z.literal('warn_member'), userId: id, notice: reason.min(3), note: reason.optional(), reportId: id.optional() }),
  z.object({ action: z.literal('ban_member'), userId: id, notice: reason.min(3), note: reason.optional(), reportId: id.optional() }),
  z.object({ action: z.literal('unban_member'), userId: id, note: reason.optional() }),
  z.object({
    action: z.literal('resolve_appeal'),
    actionId: id,
    decision: z.enum(['UPHELD', 'REVERSED']),
    response: reason.min(3),
  }),
])

export type ModerationInput = z.infer<typeof moderationSchema>

export type ModerationResult = { ok: true } | { ok: false; error: string; status: number }

const BAN_HIDE_REASON = 'Member removed from the community'

const clip = (s: string | null | undefined, n = 600) => {
  const t = (s ?? '').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/** Record a decision about a member, tell them in the app and by email. */
async function issueNotice(args: {
  userId: string
  actorId: string
  kind: NoticeKind
  action: string
  reason?: string | null
  note?: string | null
  postId?: string | null
  commentId?: string | null
  reportId?: string | null
  excerpt?: string | null
  expiresAt?: Date | null
}): Promise<string> {
  const row = await prisma.vipModerationAction.create({
    data: {
      userId: args.userId,
      actorId: args.actorId,
      action: args.action,
      reason: args.reason || null,
      note: args.note || null,
      postId: args.postId ?? null,
      commentId: args.commentId ?? null,
      reportId: args.reportId ?? null,
      excerpt: args.excerpt ? clip(args.excerpt) : null,
      expiresAt: args.expiresAt ?? null,
    },
    select: { id: true },
  })
  await notifyAccount({ userId: args.userId, type: 'MODERATION' })
  await emailNotice(args.userId, {
    kind: args.kind,
    reason: args.reason,
    until: args.expiresAt,
    excerpt: args.excerpt,
    appealable: NOTICE_APPEALABLE[args.action] ?? false,
  })
  return row.id
}

async function emailNotice(
  userId: string,
  a: { kind: NoticeKind; reason?: string | null; until?: Date | null; excerpt?: string | null; appealable: boolean },
): Promise<void> {
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } })
    if (!u) return
    await sendVipEmail(u.email, moderationNoticeEmail({ userId, name: u.name, ...a }))
  } catch (err) {
    // A notice email must never fail the moderation action (the in-app notice stands).
    console.error('[vip/moderation] notice email failed:', err)
  }
}

/** Close every open report on an item and tell each member who reported it. */
async function closeReports(
  where: { postId?: string; commentId?: string; reportedUserId?: string; id?: string },
  adminId: string,
  status: 'RESOLVED' | 'DISMISSED',
  resolution: string | null,
): Promise<void> {
  const open = await prisma.vipReport.findMany({
    where: { ...where, status: 'OPEN' },
    select: { id: true, reporterId: true, source: true, postId: true, commentId: true },
  })
  if (!open.length) return
  await prisma.vipReport.updateMany({
    where: { id: { in: open.map((r) => r.id) } },
    data: { status, resolvedById: adminId, resolvedAt: new Date(), resolution },
  })
  const told = new Set<string>()
  for (const r of open) {
    if (r.source === 'AUTO' || told.has(r.reporterId)) continue
    told.add(r.reporterId)
    await notifyAccount({ userId: r.reporterId, type: 'REPORT_UPDATE' })
  }
}

async function setSuspended(userId: string, adminId: string, internal: string | null, until: Date | null) {
  const now = new Date()
  await prisma.vipProfile.upsert({
    where: { userId },
    update: { suspendedAt: now, suspendedReason: internal, suspendedById: adminId, suspendedUntil: until },
    create: { userId, suspendedAt: now, suspendedReason: internal, suspendedById: adminId, suspendedUntil: until },
  })
}

async function liftSuspension(userId: string) {
  await prisma.vipProfile.updateMany({
    where: { userId },
    data: { suspendedAt: null, suspendedReason: null, suspendedById: null, suspendedUntil: null, bannedAt: null },
  })
}

async function memberExists(userId: string): Promise<boolean> {
  return (await prisma.user.count({ where: { id: userId } })) > 0
}

export async function applyModeration(adminId: string, a: ModerationInput): Promise<ModerationResult> {
  const now = new Date()
  const notFound: ModerationResult = { ok: false, error: 'Not found or failed', status: 404 }
  try {
    switch (a.action) {
      case 'hide_post':
        await prisma.vipPost.update({
          where: { id: a.postId },
          data: { hiddenAt: now, hiddenById: adminId, hiddenReason: a.reason || null, pinned: false },
        })
        break
      case 'restore_post':
        await prisma.vipPost.update({ where: { id: a.postId }, data: { hiddenAt: null, hiddenById: null, hiddenReason: null } })
        break
      case 'pin_post':
      case 'unpin_post':
        await prisma.vipPost.update({ where: { id: a.postId }, data: { pinned: a.action === 'pin_post' } })
        break
      case 'announce_post':
      case 'unannounce_post':
        await prisma.vipPost.update({ where: { id: a.postId }, data: { isAnnouncement: a.action === 'announce_post' } })
        break
      case 'hide_comment':
        await prisma.vipComment.update({ where: { id: a.commentId }, data: { hiddenAt: now, hiddenById: adminId } })
        break
      case 'restore_comment':
        await prisma.vipComment.update({ where: { id: a.commentId }, data: { hiddenAt: null, hiddenById: null } })
        break
      case 'resolve_report':
      case 'dismiss_report': {
        const r = await prisma.vipReport.findUnique({ where: { id: a.reportId }, select: { id: true } })
        if (!r) return notFound
        await closeReports({ id: a.reportId }, adminId, a.action === 'resolve_report' ? 'RESOLVED' : 'DISMISSED', a.resolution || null)
        break
      }
      case 'suspend_member': {
        if (!(await memberExists(a.userId))) return notFound
        const until = a.days ? new Date(now.getTime() + a.days * 86400e3) : null
        await setSuspended(a.userId, adminId, a.reason || null, until)
        await issueNotice({
          userId: a.userId,
          actorId: adminId,
          kind: 'SUSPEND',
          action: 'SUSPEND',
          reason: a.notice || null,
          note: a.reason || null,
          reportId: a.reportId,
          expiresAt: until,
        })
        if (a.reportId) await closeReports({ id: a.reportId }, adminId, 'RESOLVED', 'Member suspended')
        break
      }
      case 'unsuspend_member': {
        const p = await prisma.vipProfile.findUnique({ where: { userId: a.userId }, select: { suspendedAt: true, bannedAt: true } })
        await liftSuspension(a.userId)
        if (p?.bannedAt) await restoreBannedContent(a.userId, p.bannedAt)
        if (p?.suspendedAt) {
          await issueNotice({ userId: a.userId, actorId: adminId, kind: 'LIFT', action: 'LIFT', note: a.reason || null })
        }
        break
      }
      case 'remove_post': {
        const post = await prisma.vipPost.findUnique({ where: { id: a.postId }, select: { authorId: true, body: true } })
        if (!post) return notFound
        await prisma.vipPost.update({
          where: { id: a.postId },
          data: { hiddenAt: now, hiddenById: adminId, hiddenReason: a.note || a.notice, pinned: false },
        })
        await closeReports({ postId: a.postId }, adminId, 'RESOLVED', 'Removed')
        await issueNotice({
          userId: post.authorId,
          actorId: adminId,
          kind: 'REMOVE_POST',
          action: 'REMOVE_POST',
          reason: a.notice,
          note: a.note,
          postId: a.postId,
          reportId: a.reportId,
          excerpt: post.body,
        })
        break
      }
      case 'remove_comment': {
        const c = await prisma.vipComment.findUnique({ where: { id: a.commentId }, select: { authorId: true, body: true, postId: true } })
        if (!c) return notFound
        await prisma.vipComment.update({ where: { id: a.commentId }, data: { hiddenAt: now, hiddenById: adminId } })
        await closeReports({ commentId: a.commentId }, adminId, 'RESOLVED', 'Removed')
        await issueNotice({
          userId: c.authorId,
          actorId: adminId,
          kind: 'REMOVE_COMMENT',
          action: 'REMOVE_COMMENT',
          reason: a.notice,
          note: a.note,
          postId: c.postId,
          commentId: a.commentId,
          reportId: a.reportId,
          excerpt: c.body,
        })
        break
      }
      case 'warn_member': {
        if (!(await memberExists(a.userId))) return notFound
        await issueNotice({ userId: a.userId, actorId: adminId, kind: 'WARN', action: 'WARN', reason: a.notice, note: a.note, reportId: a.reportId })
        if (a.reportId) await closeReports({ id: a.reportId }, adminId, 'RESOLVED', 'Member warned')
        break
      }
      case 'ban_member': {
        if (!(await memberExists(a.userId))) return notFound
        const target = await prisma.user.findUnique({ where: { id: a.userId }, select: { role: true } })
        if (target?.role === 'ADMIN') return { ok: false, error: 'Team accounts can’t be banned.', status: 400 }
        await setSuspended(a.userId, adminId, a.note || null, null)
        await prisma.vipProfile.update({ where: { userId: a.userId }, data: { bannedAt: now } })
        // Their posts and comments leave the community with them (restored on unban).
        await prisma.vipPost.updateMany({
          where: { authorId: a.userId, hiddenAt: null },
          data: { hiddenAt: now, hiddenById: adminId, hiddenReason: BAN_HIDE_REASON, pinned: false },
        })
        await prisma.vipComment.updateMany({ where: { authorId: a.userId, hiddenAt: null }, data: { hiddenAt: now, hiddenById: adminId } })
        await prisma.vipFollow.deleteMany({ where: { OR: [{ followerId: a.userId }, { followingId: a.userId }] } })
        await closeReports({ reportedUserId: a.userId }, adminId, 'RESOLVED', 'Member removed')
        if (a.reportId) await closeReports({ id: a.reportId }, adminId, 'RESOLVED', 'Member removed')
        await issueNotice({ userId: a.userId, actorId: adminId, kind: 'BAN', action: 'BAN', reason: a.notice, note: a.note, reportId: a.reportId })
        break
      }
      case 'unban_member': {
        const p = await prisma.vipProfile.findUnique({ where: { userId: a.userId }, select: { bannedAt: true } })
        if (!p?.bannedAt) return { ok: false, error: 'That member is not banned.', status: 400 }
        await liftSuspension(a.userId)
        await restoreBannedContent(a.userId, p.bannedAt)
        await issueNotice({ userId: a.userId, actorId: adminId, kind: 'UNBAN', action: 'UNBAN', note: a.note })
        break
      }
      case 'resolve_appeal': {
        const act = await prisma.vipModerationAction.findUnique({ where: { id: a.actionId } })
        if (!act || act.appealStatus !== 'OPEN') return { ok: false, error: 'No open appeal on that notice.', status: 400 }
        await prisma.vipModerationAction.update({
          where: { id: act.id },
          data: { appealStatus: a.decision, appealResponse: a.response, appealResolvedAt: now, appealResolvedById: adminId },
        })
        if (a.decision === 'REVERSED') {
          if (act.action === 'REMOVE_POST' && act.postId) {
            await prisma.vipPost.updateMany({ where: { id: act.postId }, data: { hiddenAt: null, hiddenById: null, hiddenReason: null } })
          } else if (act.action === 'REMOVE_COMMENT' && act.commentId) {
            await prisma.vipComment.updateMany({ where: { id: act.commentId }, data: { hiddenAt: null, hiddenById: null } })
          } else if (act.action === 'SUSPEND' || act.action === 'BAN') {
            const p = await prisma.vipProfile.findUnique({ where: { userId: act.userId }, select: { bannedAt: true } })
            await liftSuspension(act.userId)
            if (p?.bannedAt) await restoreBannedContent(act.userId, p.bannedAt)
          }
        }
        await notifyAccount({ userId: act.userId, type: 'MODERATION' })
        await emailNotice(act.userId, {
          kind: a.decision === 'REVERSED' ? 'APPEAL_REVERSED' : 'APPEAL_UPHELD',
          reason: a.response,
          appealable: false,
        })
        break
      }
    }
  } catch (err) {
    console.error('[vip/moderation]', err)
    return notFound
  }
  await logAudit({
    userId: adminId,
    userEmail: null,
    action: `vip.moderation.${a.action}`,
    entityType: 'VipModeration',
    metadata: a,
  })
  return { ok: true }
}

/** Undo a ban's hiding: the posts it hid (by reason) and the comments hidden at the ban's instant. */
async function restoreBannedContent(userId: string, bannedAt: Date) {
  await prisma.vipPost.updateMany({
    where: { authorId: userId, hiddenReason: BAN_HIDE_REASON },
    data: { hiddenAt: null, hiddenById: null, hiddenReason: null },
  })
  await prisma.vipComment.updateMany({ where: { authorId: userId, hiddenAt: bannedAt }, data: { hiddenAt: null, hiddenById: null } })
}

/**
 * Lift timed suspensions that have run out (all of them, or one member's).
 * Called when that member next loads the clubhouse, by the admin queue page
 * and by the notify cron, so the directory catches up without a visit.
 */
export async function liftExpiredSuspensions(opts: { userId?: string } = {}): Promise<number> {
  const now = new Date()
  const due = await prisma.vipProfile.findMany({
    where: {
      ...(opts.userId ? { userId: opts.userId } : {}),
      suspendedAt: { not: null },
      suspendedUntil: { lte: now },
      bannedAt: null,
    },
    select: { userId: true },
  })
  for (const { userId } of due) {
    const { count } = await prisma.vipProfile.updateMany({
      where: { userId, suspendedAt: { not: null }, suspendedUntil: { lte: now } },
      data: { suspendedAt: null, suspendedReason: null, suspendedById: null, suspendedUntil: null },
    })
    if (count === 1) {
      await prisma.vipModerationAction.create({
        data: { userId, actorId: userId, action: 'LIFT', reason: 'Your suspension period ended.' },
      })
      await notifyAccount({ userId, type: 'MODERATION' })
    }
  }
  return due.length
}

// ─── Automatic flags (the compliance filter) ─────────────────────────────────

/**
 * The compliance filter published something it wants a person to look at:
 * an AUTO report (reporter = the author, so the existing one-per-member
 * unique keys hold) on the post or comment. Re-flagging an edited item
 * updates the open flag rather than adding another.
 */
export async function flagForReview(args: {
  authorId: string
  postId?: string
  commentId?: string
  category: ComplianceCategory
  matched?: string
}): Promise<void> {
  try {
    const reason = `Automatic flag (${args.category.replace('_', ' ').toLowerCase()})${args.matched ? `: “${args.matched}”` : ''}`
    const where = args.postId
      ? { reporterId: args.authorId, postId: args.postId }
      : { reporterId: args.authorId, commentId: args.commentId! }
    const existing = await prisma.vipReport.findFirst({ where, select: { id: true } })
    if (existing) {
      await prisma.vipReport.update({
        where: { id: existing.id },
        data: { reason, category: args.category, source: 'AUTO', status: 'OPEN', resolvedAt: null, resolvedById: null, resolution: null },
      })
      return
    }
    const r = await prisma.vipReport.create({
      data: { ...where, reason, category: args.category, source: 'AUTO' },
      select: { id: true },
    })
    await createAdminNotification({
      type: 'SYSTEM',
      title: 'Clubhouse automatic flag',
      body: `The content filter flagged a ${args.postId ? 'post' : 'comment'} for review.`,
      link: '/admin/vip',
      entityType: 'VipReport',
      entityId: r.id,
    })
  } catch (err) {
    console.error('[vip/moderation] flag failed:', err)
  }
}

// ─── The member side: notices and appeals ────────────────────────────────────

export interface NoticeView {
  id: string
  action: string
  reason: string | null
  excerpt: string | null
  expiresAt: string | null
  createdAt: string
  appealable: boolean
  appealText: string | null
  appealStatus: string | null
  appealResponse: string | null
}

export async function listNotices(userId: string): Promise<NoticeView[]> {
  const rows = await prisma.vipModerationAction.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    reason: r.reason,
    excerpt: r.excerpt,
    expiresAt: r.expiresAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    appealable: (NOTICE_APPEALABLE[r.action] ?? false) && !r.appealedAt,
    appealText: r.appealText,
    appealStatus: r.appealStatus,
    appealResponse: r.appealResponse,
  }))
}

export const APPEAL_WINDOW_DAYS = 30

/** File the one appeal a notice allows (within 30 days). */
export async function fileAppeal(userId: string, actionId: string, text: string): Promise<ModerationResult> {
  const act = await prisma.vipModerationAction.findUnique({ where: { id: actionId } })
  if (!act || act.userId !== userId) return { ok: false, error: 'Not found', status: 404 }
  if (!NOTICE_APPEALABLE[act.action]) return { ok: false, error: 'This notice can’t be appealed.', status: 400 }
  if (act.appealedAt) return { ok: false, error: 'You’ve already appealed this decision.', status: 409 }
  if (Date.now() - act.createdAt.getTime() > APPEAL_WINDOW_DAYS * 86400e3) {
    return { ok: false, error: `Appeals are open for ${APPEAL_WINDOW_DAYS} days after a decision.`, status: 400 }
  }
  const { count } = await prisma.vipModerationAction.updateMany({
    where: { id: actionId, appealedAt: null },
    data: { appealText: text, appealedAt: new Date(), appealStatus: 'OPEN' },
  })
  if (count !== 1) return { ok: false, error: 'You’ve already appealed this decision.', status: 409 }
  await createAdminNotification({
    type: 'SYSTEM',
    title: 'Clubhouse appeal',
    body: 'A member appealed a moderation decision.',
    link: '/admin/vip',
    entityType: 'VipModerationAction',
    entityId: actionId,
  })
  return { ok: true }
}
