import { NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { complianceCheck, MAX_COMMENT_CHARS, memberRateLimit, spamCheck } from '@/lib/vip/guard'
import { flagForReview } from '@/lib/vip/moderation'
import { notifyForContent } from '@/lib/vip/notify'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const editSchema = z.object({ body: z.string().max(MAX_COMMENT_CHARS) })

/**
 * PATCH /api/vip/comments/:id {body} — the author edits their own comment.
 * Marked "edited"; only NEW @mentions are notified; the filter runs again.
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const { viewer } = gate
  const { id } = await params
  const c = await prisma.vipComment.findUnique({
    where: { id },
    select: { authorId: true, body: true, hiddenAt: true, deletedAt: true, postId: true, post: { select: { hiddenAt: true } } },
  })
  if (!c || c.hiddenAt || c.deletedAt || c.post.hiddenAt) return vipJson({ error: 'Not found' }, { status: 404 })
  if (c.authorId !== viewer.userId) return vipJson({ error: 'Forbidden' }, { status: 403 })
  const wait = memberRateLimit(req, 'edit', viewer.userId)
  if (wait) return vipJson({ error: 'Too many edits. Try again shortly.', retryAfter: wait }, { status: 429 })

  const parsed = editSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Invalid comment' }, { status: 400 })
  const body = parsed.data.body.trim()
  const spam = await spamCheck({ kind: 'comment', userId: viewer.userId, body, excludeId: id })
  if (spam) return vipJson({ error: spam }, { status: 422 })
  const compliance = viewer.isAdmin ? { action: 'allow' as const } : complianceCheck(body)
  if (compliance.action === 'block') return vipJson({ error: compliance.message, code: 'compliance' }, { status: 422 })

  await prisma.vipComment.update({ where: { id }, data: { body, editedAt: new Date() } })
  if (compliance.action === 'review' && compliance.category) {
    await flagForReview({ authorId: viewer.userId, commentId: id, category: compliance.category, matched: compliance.matched })
  }
  await notifyForContent({ actorId: viewer.userId, body, postId: c.postId, commentId: id, previousBody: c.body })
  return vipJson({ ok: true })
}

/**
 * DELETE /api/vip/comments/:id — the author removes their own comment.
 * Other members' replies are never deleted with it: a comment with replies
 * (or an open report) becomes a "deleted" placeholder, kept for the team;
 * anything else is deleted outright.
 */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const { id } = await params
  const c = await prisma.vipComment.findUnique({ where: { id }, select: { authorId: true, deletedAt: true } })
  if (!c) return vipJson({ error: 'Not found' }, { status: 404 })
  if (c.authorId !== gate.viewer.userId) return vipJson({ error: 'Forbidden' }, { status: 403 })
  const [replies, reports] = await Promise.all([
    prisma.vipComment.count({ where: { parentId: id } }),
    prisma.vipReport.count({ where: { commentId: id, status: 'OPEN' } }),
  ])
  if (replies || reports) {
    if (!c.deletedAt) {
      await prisma.$transaction([
        prisma.vipComment.update({ where: { id }, data: { deletedAt: new Date() } }),
        prisma.vipReaction.deleteMany({ where: { commentId: id } }),
      ])
    }
  } else {
    await prisma.vipComment.delete({ where: { id } })
  }
  return vipJson({ ok: true })
}
