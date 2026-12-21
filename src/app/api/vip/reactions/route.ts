import { NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { isBlockedBetween } from '@/lib/vip/blocks'
import { notifyLike } from '@/lib/vip/notify'
import { REACTION_KINDS, setReaction } from '@/lib/vip/reactions'
import { canSeeSpace } from '@/lib/vip/spaces'

export const dynamic = 'force-dynamic'

const schema = z
  .object({
    postId: z.string().max(64).optional(),
    commentId: z.string().max(64).optional(),
    // The reaction picked (default: like). The same kind again removes it.
    kind: z.enum(REACTION_KINDS).optional(),
  })
  .refine((v) => !!v.postId !== !!v.commentId, 'Exactly one of postId / commentId')

/**
 * POST /api/vip/reactions {postId|commentId, kind?} — react (default: like).
 * One reaction per member per item: another kind switches it, the same kind
 * removes it. Returns { liked, kind, count, counts }.
 */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const { viewer } = gate

  const wait = memberRateLimit(req, 'reaction', viewer.userId)
  if (wait) return vipJson({ error: 'Slow down a little.', retryAfter: wait }, { status: 429 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Invalid reaction' }, { status: 400 })
  const { postId, commentId } = parsed.data

  // The item must be visible to the viewer: not hidden or deleted, its post
  // not hidden, and nobody involved blocked either way with the viewer.
  let ownerId: string
  let threadPostId: string
  if (postId) {
    const post = await prisma.vipPost.findUnique({ where: { id: postId }, select: { hiddenAt: true, authorId: true, spaceId: true, createdAt: true } })
    if (!post || post.hiddenAt || (!viewer.isAdmin && post.createdAt > new Date()) || !(await canSeeSpace(viewer, post.spaceId))) return vipJson({ error: 'Not found' }, { status: 404 })
    ownerId = post.authorId
    threadPostId = postId
  } else {
    const c = await prisma.vipComment.findUnique({
      where: { id: commentId! },
      select: { hiddenAt: true, deletedAt: true, authorId: true, postId: true, post: { select: { hiddenAt: true, authorId: true, spaceId: true } } },
    })
    if (!c || c.hiddenAt || c.deletedAt || c.post.hiddenAt || !(await canSeeSpace(viewer, c.post.spaceId))) return vipJson({ error: 'Not found' }, { status: 404 })
    if (await isBlockedBetween(viewer.userId, c.post.authorId)) return vipJson({ error: 'Not found' }, { status: 404 })
    ownerId = c.authorId
    threadPostId = c.postId
  }
  if (await isBlockedBetween(viewer.userId, ownerId)) return vipJson({ error: 'Not found' }, { status: 404 })

  const r = await setReaction({
    userId: viewer.userId,
    target: postId ? { postId } : { commentId: commentId! },
    kind: parsed.data.kind ?? 'LIKE',
  })
  if (r.created) await notifyLike({ actorId: viewer.userId, recipientId: ownerId, postId: threadPostId, commentId: commentId ?? null })
  return vipJson({ liked: !!r.mine, kind: r.mine, count: r.count, counts: r.counts })
}
