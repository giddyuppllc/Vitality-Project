import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import type { Tx } from './points'
import type { VipViewer } from './access'
import { blockedIdSet } from './blocks'
import { canSeeSpace } from './spaces'

/**
 * Polls on posts (vip_polls / vip_poll_options / vip_poll_votes, migration
 * 016). The post body is the question; 2–6 options; single choice; an
 * optional closing time. One vote per member per poll — voting again moves
 * the vote, "Remove my vote" takes it back while the poll is open. Results
 * show once the member has voted, when the poll has closed, and always to
 * the author and the team. Options can't be edited once the post is up.
 */

import { MAX_POLL_OPTIONS, MAX_POLL_OPTION_CHARS, MIN_POLL_OPTIONS } from './poll-limits'
export { MAX_POLL_OPTIONS, MAX_POLL_OPTION_CHARS, MIN_POLL_OPTIONS, POLL_DURATIONS } from './poll-limits'

export const pollInputSchema = z.object({
  options: z.array(z.string().trim().min(1).max(MAX_POLL_OPTION_CHARS)).min(MIN_POLL_OPTIONS).max(MAX_POLL_OPTIONS),
  // Days until it closes; null/undefined = open until the author's post is removed.
  closesInDays: z.union([z.literal(1), z.literal(3), z.literal(7), z.literal(14)]).nullish(),
})
export type PollInput = z.infer<typeof pollInputSchema>

/** Trimmed, de-duplicated (case-insensitive) options, or an error for the member. */
export function cleanPollOptions(options: string[]): { ok: true; options: string[] } | { ok: false; error: string } {
  const seen = new Set<string>()
  const out: string[] = []
  for (const o of options) {
    const t = o.trim().replace(/\s+/g, ' ')
    if (!t) continue
    const k = t.toLowerCase()
    if (seen.has(k)) return { ok: false, error: 'Each poll option needs to be different.' }
    seen.add(k)
    out.push(t)
  }
  if (out.length < MIN_POLL_OPTIONS) return { ok: false, error: `A poll needs at least ${MIN_POLL_OPTIONS} options.` }
  if (out.length > MAX_POLL_OPTIONS) return { ok: false, error: `A poll can have up to ${MAX_POLL_OPTIONS} options.` }
  return { ok: true, options: out }
}

export async function createPoll(tx: Tx, postId: string, options: string[], closesInDays: number | null | undefined, now = new Date()) {
  await tx.vipPoll.create({
    data: {
      postId,
      closesAt: closesInDays ? new Date(now.getTime() + closesInDays * 86400e3) : null,
      options: { create: options.map((label, i) => ({ label, sortOrder: i })) },
    },
  })
}

export interface PollView {
  id: string
  closesAt: string | null
  closed: boolean
  total: number
  myOptionId: string | null
  /** Results are visible (voted, closed, author or team). Counts are 0 otherwise. */
  showResults: boolean
  options: Array<{ id: string; label: string; votes: number }>
}

/** Polls for many posts in three queries (polls+options, counts, the viewer's votes). */
export async function pollViews(posts: Array<{ id: string; authorId: string }>, viewer: Pick<VipViewer, 'userId' | 'isAdmin'>, now = new Date()): Promise<Map<string, PollView>> {
  const out = new Map<string, PollView>()
  if (!posts.length) return out
  const polls = await prisma.vipPoll.findMany({
    where: { postId: { in: posts.map((p) => p.id) } },
    include: { options: { orderBy: { sortOrder: 'asc' }, select: { id: true, label: true } } },
  })
  if (!polls.length) return out
  const pollIds = polls.map((p) => p.id)
  const [counts, mine] = await Promise.all([
    prisma.vipPollVote.groupBy({ by: ['optionId'], where: { pollId: { in: pollIds } }, _count: { _all: true } }),
    prisma.vipPollVote.findMany({ where: { pollId: { in: pollIds }, userId: viewer.userId }, select: { pollId: true, optionId: true } }),
  ])
  const countBy = new Map(counts.map((c) => [c.optionId, c._count._all]))
  const mineBy = new Map(mine.map((m) => [m.pollId, m.optionId]))
  const authorBy = new Map(posts.map((p) => [p.id, p.authorId]))
  for (const p of polls) {
    const closed = !!p.closesAt && p.closesAt <= now
    const myOptionId = mineBy.get(p.id) ?? null
    const showResults = closed || !!myOptionId || viewer.isAdmin || authorBy.get(p.postId) === viewer.userId
    const options = p.options.map((o) => ({ id: o.id, label: o.label, votes: showResults ? (countBy.get(o.id) ?? 0) : 0 }))
    const total = p.options.reduce((s, o) => s + (countBy.get(o.id) ?? 0), 0)
    out.set(p.postId, { id: p.id, closesAt: p.closesAt?.toISOString() ?? null, closed, total, myOptionId, showResults, options })
  }
  return out
}

export type VoteResult = { ok: true; poll: PollView } | { ok: false; status: number; error: string }

/**
 * Vote (optionId) or take the vote back (null). The post must be one the
 * viewer can see: not hidden, its author active and not blocked either way.
 */
export async function votePoll(viewer: VipViewer, postId: string, optionId: string | null, now = new Date()): Promise<VoteResult> {
  const post = await prisma.vipPost.findUnique({
    where: { id: postId },
    select: { id: true, authorId: true, hiddenAt: true, spaceId: true, createdAt: true, author: { select: { vipProfile: { select: { deactivatedAt: true } } } }, poll: { select: { id: true, closesAt: true, options: { select: { id: true } } } } },
  })
  if (!post || post.hiddenAt || post.author.vipProfile?.deactivatedAt || !post.poll || (!viewer.isAdmin && post.createdAt > now)) return { ok: false, status: 404, error: 'Not found' }
  if ((await blockedIdSet(viewer.userId)).has(post.authorId)) return { ok: false, status: 404, error: 'Not found' }
  if (!(await canSeeSpace(viewer, post.spaceId))) return { ok: false, status: 404, error: 'Not found' }
  const poll = post.poll
  if (poll.closesAt && poll.closesAt <= now) return { ok: false, status: 409, error: 'This poll has closed.' }
  if (optionId && !poll.options.some((o) => o.id === optionId)) return { ok: false, status: 400, error: 'That option is not in this poll.' }
  if (optionId) {
    try {
      await prisma.vipPollVote.upsert({
        where: { pollId_userId: { pollId: poll.id, userId: viewer.userId } },
        create: { pollId: poll.id, optionId, userId: viewer.userId },
        update: { optionId },
      })
    } catch (e) {
      // Two first votes at once: the unique (poll, member) keeps one row; move it.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e
      await prisma.vipPollVote.updateMany({ where: { pollId: poll.id, userId: viewer.userId }, data: { optionId } })
    }
  } else {
    await prisma.vipPollVote.deleteMany({ where: { pollId: poll.id, userId: viewer.userId } })
  }
  const view = (await pollViews([{ id: post.id, authorId: post.authorId }], viewer, now)).get(post.id)!
  return { ok: true, poll: view }
}
