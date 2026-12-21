import { NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { canSeeSpace } from '@/lib/vip/spaces'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { createAdminNotification } from '@/lib/notifications'
import { isBlockedBetween } from '@/lib/vip/blocks'
import { memberWhere } from '@/lib/vip/members'
import { REPORT_CATEGORIES } from '@/lib/vip/moderation'

export const dynamic = 'force-dynamic'

const schema = z
  .object({
    postId: z.string().max(64).optional(),
    commentId: z.string().max(64).optional(),
    messageId: z.string().max(64).optional(),
    /** A member (their profile, name, photo or behaviour). */
    userId: z.string().max(64).optional(),
    category: z.enum(REPORT_CATEGORIES).optional(),
    reason: z.string().trim().max(1000).default(''),
  })
  .refine((v) => [v.postId, v.commentId, v.messageId, v.userId].filter(Boolean).length === 1, 'Exactly one of postId / commentId / messageId / userId')
  // A category is enough on its own; "Something else" (or no category) needs words.
  .refine((v) => (v.category && v.category !== 'OTHER') || v.reason.length >= 3, 'Please say briefly what is wrong.')

/**
 * POST /api/vip/reports — flag a post, comment or direct message for the
 * admin moderation queue (/admin/vip). One report per member per item. A
 * message can only be reported by someone in its conversation (not its
 * sender); reporting it lets the team open that one conversation.
 */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const { viewer } = gate

  const wait = memberRateLimit(req, 'report', viewer.userId)
  if (wait) return vipJson({ error: 'Too many reports. Try again later.', retryAfter: wait }, { status: 429 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Please say briefly what is wrong.' }, { status: 400 })
  const { postId, commentId, messageId, userId, category } = parsed.data
  const reason = parsed.data.reason || '(no details given)'

  let conversationId: string | null = null
  if (messageId) {
    const msg = await prisma.vipMessage.findUnique({
      where: { id: messageId },
      select: { senderId: true, conversationId: true },
    })
    const member = msg
      ? await prisma.vipConversationParticipant.findFirst({
          where: { conversationId: msg.conversationId, userId: viewer.userId, leftAt: null },
          select: { id: true },
        })
      : null
    if (!msg || !member) return vipJson({ error: 'Not found' }, { status: 404 })
    if (msg.senderId === viewer.userId) return vipJson({ error: 'You can’t report your own message.' }, { status: 400 })
    conversationId = msg.conversationId
  } else if (userId) {
    if (userId === viewer.userId) return vipJson({ error: 'You can’t report yourself.' }, { status: 400 })
    const exists = await prisma.user.count({ where: { AND: [memberWhere, { id: userId }] } })
    if (!exists) return vipJson({ error: 'Not found' }, { status: 404 })
  } else {
    // Only content the viewer can see: not hidden, not by someone blocked either way, not their own.
    const item = postId
      ? await prisma.vipPost.findUnique({ where: { id: postId }, select: { authorId: true, hiddenAt: true, spaceId: true } })
      : await prisma.vipComment.findUnique({ where: { id: commentId! }, select: { authorId: true, hiddenAt: true, post: { select: { spaceId: true } } } })
    const itemSpace = item ? ('spaceId' in item ? item.spaceId : item.post.spaceId) : null
    if (!item || item.hiddenAt || (await isBlockedBetween(viewer.userId, item.authorId)) || !(await canSeeSpace(viewer, itemSpace))) {
      return vipJson({ error: 'Not found' }, { status: 404 })
    }
    if (item.authorId === viewer.userId) return vipJson({ error: 'You can’t report your own post or comment.' }, { status: 400 })
  }

  const already = await prisma.vipReport.findFirst({
    where: {
      reporterId: viewer.userId,
      status: userId ? 'OPEN' : undefined,
      ...(postId ? { postId } : commentId ? { commentId } : messageId ? { messageId } : { reportedUserId: userId }),
    },
    select: { id: true },
  })
  if (already) return vipJson({ ok: true, duplicate: true })

  const report = await prisma.vipReport.create({
    data: {
      reporterId: viewer.userId,
      postId: postId ?? null,
      commentId: commentId ?? null,
      messageId: messageId ?? null,
      reportedUserId: userId ?? null,
      conversationId,
      reason,
      category: category ?? null,
      source: 'MEMBER',
    },
    select: { id: true },
  })
  const kind = postId ? 'post' : commentId ? 'comment' : messageId ? 'direct message' : 'member'
  await createAdminNotification({
    type: 'SYSTEM',
    title: 'Clubhouse report',
    body: `A member reported a ${kind} in the clubhouse.`,
    link: '/admin/vip',
    entityType: 'VipReport',
    entityId: report.id,
  })
  return vipJson({ ok: true }, { status: 201 })
}
