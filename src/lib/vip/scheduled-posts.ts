import { prisma } from '@/lib/prisma'
import { notifyForContent } from './notify'

/**
 * Team posts scheduled for later (POST /api/vip/posts {scheduledFor}). The
 * post's createdAt is the publish time, so feeds show it to members from
 * that moment on their own. This sweep (every vip-lifecycle cron run) sends
 * the post's @mention notifications once it is live: each post is claimed by
 * clearing scheduledAt in one conditional update, so overlapping runs notify
 * once.
 */
export async function publishScheduledPosts(now = new Date()): Promise<number> {
  const due = await prisma.vipPost.findMany({
    where: { scheduledAt: { not: null, lte: now } },
    select: { id: true, authorId: true, body: true, hiddenAt: true },
    take: 200,
  })
  let n = 0
  for (const p of due) {
    const claim = await prisma.vipPost.updateMany({ where: { id: p.id, scheduledAt: { not: null } }, data: { scheduledAt: null } })
    if (claim.count !== 1) continue
    if (!p.hiddenAt) await notifyForContent({ actorId: p.authorId, body: p.body, postId: p.id })
    n += 1
  }
  return n
}
