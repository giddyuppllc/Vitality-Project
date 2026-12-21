
import { prisma } from '@/lib/prisma'

/**
 * Community insights for the owner (/admin/vip/insights): how alive the
 * Clubhouse is over a window. Aggregates only (counts, top items) — a fixed
 * number of queries, whatever the size of the community.
 */
export interface Insights {
  days: number
  activeMembers: number
  activeToday: number
  newMembers: number
  posts: number
  comments: number
  reactions: number
  pollVotes: number
  messages: number
  rsvps: number
  daily: Array<{ day: string; posts: number; comments: number }>
  topPosts: Array<{ id: string; excerpt: string; author: string; reactions: number; comments: number }>
  spaces: Array<{ name: string; slug: string; posts: number; members: number }>
  topContributors: Array<{ userId: string; name: string; posts: number; comments: number }>
}

export async function communityInsights(days = 30, now = new Date()): Promise<Insights> {
  const since = new Date(now.getTime() - days * 86400e3)
  const dayAgo = new Date(now.getTime() - 86400e3)
  const visible = { hiddenAt: null, createdAt: { gte: since, lte: now } }
  const [activeMembers, activeToday, newMembers, posts, comments, reactions, pollVotes, messages, rsvps] = await Promise.all([
    prisma.vipProfile.count({ where: { lastActiveAt: { gte: since } } }),
    prisma.vipProfile.count({ where: { lastActiveAt: { gte: dayAgo } } }),
    prisma.membership.count({ where: { paymentConfirmedAt: { gte: since } } }),
    prisma.vipPost.count({ where: visible }),
    prisma.vipComment.count({ where: { hiddenAt: null, deletedAt: null, createdAt: { gte: since } } }),
    prisma.vipReaction.count({ where: { createdAt: { gte: since } } }),
    prisma.vipPollVote.count({ where: { createdAt: { gte: since } } }),
    prisma.vipMessage.count({ where: { createdAt: { gte: since } } }),
    prisma.vipEventRsvp.count({ where: { createdAt: { gte: since } } }),
  ])
  // Raw SQL takes the window as plain UTC timestamps (the columns are
  // timestamp without time zone, written in UTC by Prisma).
  const ts = (d: Date) => d.toISOString().replace('T', ' ').replace('Z', '')
  const sinceTs = ts(since)
  const nowTs = ts(now)
  const [dailyPosts, dailyComments, top, spaceRows, contributors] = await Promise.all([
    prisma.$queryRaw<{ day: Date; n: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day, count(*) AS n FROM vip_posts
       WHERE "hiddenAt" IS NULL AND "createdAt" >= ${sinceTs}::timestamp AND "createdAt" <= ${nowTs}::timestamp GROUP BY 1`,
    prisma.$queryRaw<{ day: Date; n: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day, count(*) AS n FROM vip_comments
       WHERE "hiddenAt" IS NULL AND "deletedAt" IS NULL AND "createdAt" >= ${sinceTs}::timestamp GROUP BY 1`,
    prisma.vipPost.findMany({
      where: visible,
      orderBy: [{ reactions: { _count: 'desc' } }, { comments: { _count: 'desc' } }, { createdAt: 'desc' }],
      take: 5,
      select: {
        id: true,
        body: true,
        author: { select: { name: true, username: true, vipProfile: { select: { displayName: true } } } },
        _count: { select: { reactions: true, comments: { where: { hiddenAt: null, deletedAt: null } } } },
      },
    }),
    prisma.vipSpace.findMany({
      where: { archived: false },
      select: { name: true, slug: true, _count: { select: { posts: { where: visible }, members: { where: { status: 'ACTIVE' } } } } },
    }),
    prisma.$queryRaw<{ userId: string; posts: bigint; comments: bigint }[]>`
      SELECT u."userId", sum(u.p) AS posts, sum(u.c) AS comments FROM (
        SELECT "authorId" AS "userId", 1 AS p, 0 AS c FROM vip_posts WHERE "hiddenAt" IS NULL AND "createdAt" >= ${sinceTs}::timestamp AND "createdAt" <= ${nowTs}::timestamp
        UNION ALL
        SELECT "authorId", 0, 1 FROM vip_comments WHERE "hiddenAt" IS NULL AND "deletedAt" IS NULL AND "createdAt" >= ${sinceTs}::timestamp
      ) u GROUP BY u."userId" ORDER BY sum(u.p) * 3 + sum(u.c) DESC LIMIT 5`,
  ])
  const users = contributors.length
    ? await prisma.user.findMany({
        where: { id: { in: contributors.map((c) => c.userId) } },
        select: { id: true, name: true, username: true, vipProfile: { select: { displayName: true } } },
      })
    : []
  const nameOf = (u: { name: string | null; username: string | null; vipProfile: { displayName: string | null } | null } | undefined) =>
    u?.vipProfile?.displayName || u?.name || u?.username || 'Member'
  const key = (d: Date) => d.toISOString().slice(0, 10)
  const pBy = new Map(dailyPosts.map((r) => [key(new Date(r.day)), Number(r.n)]))
  const cBy = new Map(dailyComments.map((r) => [key(new Date(r.day)), Number(r.n)]))
  const daily: Insights['daily'] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = key(new Date(now.getTime() - i * 86400e3))
    daily.push({ day: d, posts: pBy.get(d) ?? 0, comments: cBy.get(d) ?? 0 })
  }
  return {
    days,
    activeMembers,
    activeToday,
    newMembers,
    posts,
    comments,
    reactions,
    pollVotes,
    messages,
    rsvps,
    daily,
    topPosts: top.map((p) => ({
      id: p.id,
      excerpt: p.body.replace(/\s+/g, ' ').slice(0, 120),
      author: nameOf(p.author),
      reactions: p._count.reactions,
      comments: p._count.comments,
    })),
    spaces: spaceRows
      .map((s) => ({ name: s.name, slug: s.slug, posts: s._count.posts, members: s._count.members }))
      .sort((a, b) => b.posts - a.posts || b.members - a.members)
      .slice(0, 8),
    topContributors: contributors.map((c) => ({
      userId: c.userId,
      name: nameOf(users.find((u) => u.id === c.userId)),
      posts: Number(c.posts),
      comments: Number(c.comments),
    })),
  }
}

export const INSIGHT_WINDOWS = [7, 30, 90] as const
