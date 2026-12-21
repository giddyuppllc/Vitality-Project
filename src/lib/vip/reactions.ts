import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/**
 * Reactions on posts and comments (vip_reactions.kind). One reaction per
 * member per item: picking another kind switches it, picking the same kind
 * again removes it. "Like" stays the default (a tap), so everything that
 * counted likes keeps working — likeCount is now the total of all reactions.
 */
export { REACTION_KINDS, REACTION_LABELS, isReactionKind, type ReactionKind, type ReactionCounts } from './reaction-kinds'
import { isReactionKind, type ReactionCounts, type ReactionKind } from './reaction-kinds'

/** Per-kind counts for many posts (one grouped query). */
export async function postReactionCounts(postIds: string[]): Promise<Map<string, ReactionCounts>> {
  const out = new Map<string, ReactionCounts>()
  if (!postIds.length) return out
  const rows = await prisma.vipReaction.groupBy({ by: ['postId', 'kind'], where: { postId: { in: postIds } }, _count: { _all: true } })
  for (const r of rows) {
    if (!r.postId || !isReactionKind(r.kind)) continue
    const m = out.get(r.postId) ?? {}
    m[r.kind] = r._count._all
    out.set(r.postId, m)
  }
  return out
}

/** Per-kind counts for many comments (one grouped query). */
export async function commentReactionCounts(commentIds: string[]): Promise<Map<string, ReactionCounts>> {
  const out = new Map<string, ReactionCounts>()
  if (!commentIds.length) return out
  const rows = await prisma.vipReaction.groupBy({ by: ['commentId', 'kind'], where: { commentId: { in: commentIds } }, _count: { _all: true } })
  for (const r of rows) {
    if (!r.commentId || !isReactionKind(r.kind)) continue
    const m = out.get(r.commentId) ?? {}
    m[r.kind] = r._count._all
    out.set(r.commentId, m)
  }
  return out
}

/**
 * Set the viewer's reaction on one item. kind = the reaction picked; the
 * same kind again (or null) removes it. Returns the new state.
 */
export async function setReaction(args: {
  userId: string
  target: { postId: string } | { commentId: string }
  kind: ReactionKind | null
}): Promise<{ mine: ReactionKind | null; created: boolean; count: number; counts: ReactionCounts }> {
  const { userId, target } = args
  const where = 'postId' in target ? { userId, postId: target.postId } : { userId, commentId: target.commentId }
  let created = false
  const run = () => prisma.$transaction(async (tx) => {
    const existing = await tx.vipReaction.findMany({ where, select: { id: true, kind: true }, orderBy: { createdAt: 'asc' } })
    const current = existing[0]
    // Stray duplicates (an old double-tap race on different kinds) are folded away.
    if (existing.length > 1) await tx.vipReaction.deleteMany({ where: { id: { in: existing.slice(1).map((e) => e.id) } } })
    if (!args.kind || current?.kind === args.kind) {
      if (current) await tx.vipReaction.delete({ where: { id: current.id } })
      return null
    }
    if (current) {
      await tx.vipReaction.update({ where: { id: current.id }, data: { kind: args.kind } })
      return args.kind
    }
    await tx.vipReaction.create({ data: { ...where, kind: args.kind } })
    created = true
    return args.kind
  })
  let mine: ReactionKind | null
  try {
    mine = await run()
  } catch (e) {
    // Double-tap race: the other request already wrote this exact reaction.
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e
    created = false
    mine = args.kind
  }
  const counts = 'postId' in target ? (await postReactionCounts([target.postId])).get(target.postId) ?? {} : (await commentReactionCounts([target.commentId])).get(target.commentId) ?? {}
  const count = Object.values(counts).reduce((s, n) => s + (n ?? 0), 0)
  return { mine, created, count, counts }
}
