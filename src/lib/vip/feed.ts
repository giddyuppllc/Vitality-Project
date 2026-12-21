import type { MembershipTier, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { VipViewer } from './access'
import { blockedIdSet } from './blocks'
import { cached, invalidateTags } from '@/lib/data-cache'
import { commentReactionCounts, isReactionKind, postReactionCounts, type ReactionCounts, type ReactionKind } from './reactions'
import { pollViews, type PollView } from './polls'
import { hiddenSpaceIds, visiblePostWhere } from './spaces'
import { previewsFor, type LinkPreview } from './link-preview'

/**
 * Read models for the community, shared by the server pages and the JSON
 * APIs so both apply the same visibility rules:
 *  - hidden posts/comments never reach members (admins see them flagged)
 *  - posts and comments by anyone blocked either way never reach the viewer
 *  - everything is behind requireVipPage/requireVipApi — these helpers do
 *    NOT check access themselves, callers must.
 */

export const FEED_PAGE_SIZE = 20

/** Authors who paused their community profile are out of every list (lib/vip/account.ts). */
const activeAuthor: Prisma.UserWhereInput = { NOT: { vipProfile: { deactivatedAt: { not: null } } } }

/** Members the viewer muted (one-way, silent): out of feeds, tag pages and search. */
async function mutedIdSet(userId: string): Promise<Set<string>> {
  const rows = await prisma.vipMute.findMany({ where: { muterId: userId }, select: { mutedId: true } })
  return new Set(rows.map((r) => r.mutedId))
}

const authorSelect = {
  id: true,
  name: true,
  username: true,
  role: true,
  vipProfile: { select: { displayName: true, avatarUrl: true } },
  membership: { select: { tier: true, status: true } },
} satisfies Prisma.UserSelect

type AuthorRow = Prisma.UserGetPayload<{ select: typeof authorSelect }>

export interface AuthorView {
  id: string
  displayName: string
  username: string | null
  avatarUrl: string | null
  tier: MembershipTier
  isAdmin: boolean
}

export function toAuthor(a: AuthorRow): AuthorView {
  const tier: MembershipTier =
    a.membership && a.membership.status === 'ACTIVE' ? a.membership.tier : 'NONE'
  return {
    id: a.id,
    displayName: a.vipProfile?.displayName || a.name || a.username || 'Member',
    username: a.username,
    avatarUrl: a.vipProfile?.avatarUrl ?? null,
    tier,
    isAdmin: a.role === 'ADMIN',
  }
}

export interface PostView {
  id: string
  body: string
  imageUrl: string | null
  /** Every image on the post, in order (older posts: just imageUrl). */
  images: string[]
  videoUrl: string | null
  pinned: boolean
  isAnnouncement: boolean
  hidden: boolean
  editedAt: string | null
  createdAt: string
  space: { slug: string; name: string } | null
  author: AuthorView
  likeCount: number
  commentCount: number
  likedByMe: boolean
  bookmarkedByMe: boolean
  /** The viewer's reaction (lib/vip/reactions.ts); likeCount is the total of all reactions. */
  myReaction: ReactionKind | null
  reactionCounts: ReactionCounts
  poll: PollView | null
  /** A team post scheduled for later (only the team sees it until createdAt). */
  scheduled: boolean
  /** Cached preview of the first ordinary link (lib/vip/link-preview.ts). */
  linkPreview: LinkPreview | null
}

const postInclude = (viewerId: string) =>
  ({
    author: { select: authorSelect },
    space: { select: { slug: true, name: true } },
    reactions: { where: { userId: viewerId }, select: { id: true, kind: true }, take: 1 },
    images: { orderBy: { sortOrder: 'asc' }, select: { url: true } },
    bookmarks: { where: { userId: viewerId }, select: { id: true } },
    _count: { select: { reactions: true, comments: { where: { hiddenAt: null, deletedAt: null } } } },
  }) satisfies Prisma.VipPostInclude

type PostRow = Prisma.VipPostGetPayload<{ include: ReturnType<typeof postInclude> }>

function toPost(p: PostRow): PostView {
  const images = p.images.length ? p.images.map((i) => i.url) : p.imageUrl ? [p.imageUrl] : []
  return {
    id: p.id,
    body: p.body,
    imageUrl: p.imageUrl,
    images,
    videoUrl: p.videoUrl,
    pinned: p.pinned,
    isAnnouncement: p.isAnnouncement,
    hidden: !!p.hiddenAt,
    editedAt: p.editedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    space: p.space,
    author: toAuthor(p.author),
    likeCount: p._count.reactions,
    commentCount: p._count.comments,
    likedByMe: p.reactions.length > 0,
    bookmarkedByMe: p.bookmarks.length > 0,
    myReaction: p.reactions[0] && isReactionKind(p.reactions[0].kind) ? p.reactions[0].kind : null,
    reactionCounts: {},
    poll: null,
    scheduled: p.createdAt.getTime() > Date.now(),
    linkPreview: null,
  }
}

/**
 * Per-kind reaction counts and polls for a page of posts: a fixed number of
 * grouped queries for the whole page, never one per post.
 */
async function decorate(rows: PostRow[], viewer: Pick<VipViewer, 'userId' | 'isAdmin'>): Promise<PostView[]> {
  const views = rows.map(toPost)
  if (!views.length) return views
  const [counts, polls, previews] = await Promise.all([
    postReactionCounts(views.map((v) => v.id)),
    pollViews(rows.map((r) => ({ id: r.id, authorId: r.authorId })), viewer),
    previewsFor(views.filter((v) => !v.videoUrl).map((v) => ({ id: v.id, body: v.body }))),
  ])
  for (const v of views) {
    v.reactionCounts = counts.get(v.id) ?? {}
    v.poll = polls.get(v.id) ?? null
    v.linkPreview = previews.get(v.id) ?? null
  }
  return views
}

export type FeedSort = 'new' | 'top'
/** "Top" ranks the last 7 days by reactions, then comments. */
export const TOP_WINDOW_DAYS = 7

export async function listFeed(args: {
  viewer: VipViewer
  space?: string | null
  q?: string | null
  cursor?: string | null
  /** Only posts by people the viewer follows (no pinned block). */
  following?: boolean
  /** Only posts carrying this #hashtag (normalised, no '#'). */
  tag?: string | null
  /** Only this member's posts (profile grid). */
  authorId?: string | null
  /** new (default) or top (most reactions in the last 7 days; offset cursor "o:<n>"). */
  sort?: FeedSort | null
}): Promise<{ pinned: PostView[]; posts: PostView[]; nextCursor: string | null }> {
  const q = args.q?.trim().slice(0, 100) || null
  const where: Prisma.VipPostWhereInput = { hiddenAt: null, author: activeAuthor }
  // Scheduled team posts (createdAt in the future) stay with the team until then.
  if (!args.viewer.isAdmin) where.createdAt = { lte: new Date() }
  if (args.space) where.space = { slug: args.space, archived: false }
  if (q) where.body = { contains: q, mode: 'insensitive' }
  if (args.tag) where.hashtags = { some: { tag: args.tag } }

  const [blocked, muted, hiddenSpaces] = await Promise.all([
    blockedIdSet(args.viewer.userId),
    // A member's own profile grid still shows them; everywhere else a mute hides them.
    args.authorId ? Promise.resolve(new Set<string>()) : mutedIdSet(args.viewer.userId),
    hiddenSpaceIds(args.viewer),
  ])
  // Private spaces the viewer is not in never reach them (lib/vip/spaces.ts).
  if (hiddenSpaces.length) where.AND = [visiblePostWhere(hiddenSpaces)]
  const hidden = new Set([...blocked, ...muted])
  const authorFilter: Prisma.StringFilter = {}
  if (hidden.size) authorFilter.notIn = [...hidden]
  if (args.following) {
    const rows = await prisma.vipFollow.findMany({
      where: { followerId: args.viewer.userId },
      select: { followingId: true },
    })
    authorFilter.in = rows.map((r) => r.followingId).filter((id) => !hidden.has(id))
  }
  if (args.authorId) authorFilter.equals = args.authorId
  if (Object.keys(authorFilter).length) where.authorId = authorFilter

  const include = postInclude(args.viewer.userId)
  if (args.sort === 'top') {
    const offset = Math.min(Math.max(Number.parseInt((args.cursor ?? '').replace(/^o:/, ''), 10) || 0, 0), 1000)
    const rows = await prisma.vipPost.findMany({
      where: { ...where, createdAt: { gte: new Date(Date.now() - TOP_WINDOW_DAYS * 86400e3), lte: new Date() } },
      include,
      orderBy: [{ reactions: { _count: 'desc' } }, { comments: { _count: 'desc' } }, { createdAt: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: FEED_PAGE_SIZE + 1,
    })
    const hasMore = rows.length > FEED_PAGE_SIZE
    const page = rows.slice(0, FEED_PAGE_SIZE)
    return { pinned: [], posts: await decorate(page, args.viewer), nextCursor: hasMore ? `o:${offset + FEED_PAGE_SIZE}` : null }
  }

  const special = !!(q || args.following || args.tag || args.authorId)
  const pinned =
    !args.cursor && !special
      ? await prisma.vipPost.findMany({
          where: { ...where, pinned: true },
          include,
          orderBy: { createdAt: 'desc' },
          take: 5,
        })
      : []

  const rows = await prisma.vipPost.findMany({
    where: special ? where : { ...where, pinned: false },
    include,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: FEED_PAGE_SIZE + 1,
    ...(args.cursor ? { cursor: { id: args.cursor }, skip: 1 } : {}),
  })
  const hasMore = rows.length > FEED_PAGE_SIZE
  const page = rows.slice(0, FEED_PAGE_SIZE)
  const [pinnedViews, postViews] = await Promise.all([decorate(pinned, args.viewer), decorate(page, args.viewer)])
  return {
    pinned: pinnedViews,
    posts: postViews,
    nextCursor: hasMore ? page[page.length - 1].id : null,
  }
}

/** The viewer's saved posts, newest save first. Cursor = bookmark id. */
export async function listBookmarks(args: {
  viewer: VipViewer
  cursor?: string | null
}): Promise<{ posts: PostView[]; nextCursor: string | null }> {
  const [hidden, hiddenSpaces] = await Promise.all([blockedIdSet(args.viewer.userId), hiddenSpaceIds(args.viewer)])
  const rows = await prisma.vipBookmark.findMany({
    where: {
      userId: args.viewer.userId,
      post: { hiddenAt: null, createdAt: { lte: new Date() }, author: activeAuthor, ...(hidden.size ? { authorId: { notIn: [...hidden] } } : {}), ...visiblePostWhere(hiddenSpaces) },
    },
    include: { post: { include: postInclude(args.viewer.userId) } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: FEED_PAGE_SIZE + 1,
    ...(args.cursor ? { cursor: { id: args.cursor }, skip: 1 } : {}),
  })
  const hasMore = rows.length > FEED_PAGE_SIZE
  const page = rows.slice(0, FEED_PAGE_SIZE)
  return { posts: await decorate(page.map((b) => b.post), args.viewer), nextCursor: hasMore ? page[page.length - 1].id : null }
}

/** One post as a card, or null when the viewer may not see it (hidden or blocked). */
export async function getPostView(viewer: VipViewer, postId: string): Promise<PostView | null> {
  const p = await prisma.vipPost.findFirst({ where: { id: postId, author: activeAuthor }, include: postInclude(viewer.userId) })
  if (!p || p.hiddenAt) return null
  if (!viewer.isAdmin && p.createdAt > new Date()) return null
  if ((await blockedIdSet(viewer.userId)).has(p.authorId)) return null
  if (p.spaceId && (await hiddenSpaceIds(viewer)).includes(p.spaceId)) return null
  return (await decorate([p], viewer))[0]
}

export interface CommentView {
  id: string
  body: string
  parentId: string | null
  hidden: boolean
  /** The author deleted it after others replied: shown as a placeholder (body empty for members). */
  deleted: boolean
  createdAt: string
  editedAt: string | null
  author: AuthorView
  likeCount: number
  likedByMe: boolean
  myReaction: ReactionKind | null
  reactionCounts: ReactionCounts
  replies: CommentView[]
}

export async function getThread(
  viewer: VipViewer,
  postId: string,
): Promise<{ post: PostView; comments: CommentView[] } | null> {
  const include = postInclude(viewer.userId)
  const post = await prisma.vipPost.findFirst({ where: { id: postId, ...(viewer.isAdmin ? {} : { author: activeAuthor }) }, include })
  if (!post) return null
  if (post.hiddenAt && !viewer.isAdmin) return null
  if (!viewer.isAdmin && post.createdAt > new Date()) return null
  const hidden = await blockedIdSet(viewer.userId)
  if (hidden.has(post.authorId)) return null
  if (post.spaceId && (await hiddenSpaceIds(viewer)).includes(post.spaceId)) return null

  const rows = await prisma.vipComment.findMany({
    where: {
      postId,
      ...(viewer.isAdmin ? {} : { hiddenAt: null, author: activeAuthor }),
      ...(hidden.size ? { authorId: { notIn: [...hidden] } } : {}),
    },
    include: {
      author: { select: authorSelect },
      reactions: { where: { userId: viewer.userId }, select: { id: true, kind: true }, take: 1 },
      _count: { select: { reactions: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 500,
  })
  const counts = await commentReactionCounts(rows.map((c) => c.id))
  const views = new Map<string, CommentView>()
  for (const c of rows) {
    views.set(c.id, {
      id: c.id,
      body: c.deletedAt && !viewer.isAdmin ? '' : c.body,
      parentId: c.parentId,
      hidden: !!c.hiddenAt,
      deleted: !!c.deletedAt,
      createdAt: c.createdAt.toISOString(),
      editedAt: c.editedAt?.toISOString() ?? null,
      author: toAuthor(c.author),
      likeCount: c._count.reactions,
      likedByMe: c.reactions.length > 0,
      myReaction: c.reactions[0] && isReactionKind(c.reactions[0].kind) ? c.reactions[0].kind : null,
      reactionCounts: counts.get(c.id) ?? {},
      replies: [],
    })
  }
  const top: CommentView[] = []
  for (const v of views.values()) {
    const parent = v.parentId ? views.get(v.parentId) : null
    if (parent) parent.replies.push(v)
    else if (!v.parentId) top.push(v)
  }
  // A deleted comment whose replies are all gone has nothing left to hold up.
  return { post: (await decorate([post], viewer))[0], comments: top.filter((c) => !c.deleted || c.replies.length > 0 || viewer.isAdmin) }
}

/**
 * The community spaces (same for every member): read by the members' shell on
 * every page, so cached; the admin space editor invalidates at once
 * (invalidateSpaces).
 */
export const VIP_SPACES_TAG = 'vip-spaces'

export async function listSpaces() {
  return cached(
    'vip:spaces',
    [VIP_SPACES_TAG],
    5 * 60_000,
    () =>
      prisma.vipSpace.findMany({
        where: { archived: false },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { id: true, slug: true, name: true, description: true, adminOnly: true },
      }),
    { staleMs: 24 * 60 * 60_000 },
  )
}

/** After any write to vip_spaces. */
export function invalidateSpaces(): void {
  invalidateTags(VIP_SPACES_TAG)
}

export { authorSelect }
