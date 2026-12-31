import type { KnowledgeTopic, MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { canOpen } from './shared'
import { sourcesOf, targetsOf } from './links'
import { videosFor, type VideoCard, type Viewer } from './videos'

/** Research topics (member side). */

export interface TopicCard {
  id: string
  slug: string
  title: string
  summary: string
  coverImage: string | null
  tags: string[]
  minTier: MembershipTier
  featured: boolean
  allowed: boolean
}

const card = (t: KnowledgeTopic, viewer: Viewer): TopicCard => ({
  id: t.id,
  slug: t.slug,
  title: t.title,
  summary: t.summary,
  coverImage: t.coverImage,
  tags: t.tags,
  minTier: t.minTier,
  featured: t.featured,
  allowed: canOpen(t, viewer),
})

export async function listTopics(viewer: Viewer, filter: { q?: string; tag?: string } = {}): Promise<{ topics: TopicCard[]; tags: string[] }> {
  const all = await prisma.knowledgeTopic.findMany({
    where: { published: true },
    orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { publishedAt: 'desc' }, { createdAt: 'desc' }],
    take: 500,
  })
  const q = (filter.q ?? '').trim().toLowerCase()
  const list = all.filter(
    (t) =>
      (!filter.tag || t.tags.includes(filter.tag)) &&
      // The body is searched too, but a locked topic's body never reaches the page.
      (!q || [t.title, t.summary, ...t.tags, t.body].some((s) => s.toLowerCase().includes(q))),
  )
  return { topics: list.map((t) => card(t, viewer)), tags: [...new Set(all.flatMap((t) => t.tags))].sort() }
}

export interface TopicProduct {
  id: string
  slug: string
  name: string
  image: string | null
}

export interface TopicPage {
  topic: TopicCard & { updatedAt: Date }
  /** Only when allowed. */
  body: string | null
  products: TopicProduct[]
  videos: VideoCard[]
}

async function activeProducts(ids: string[]): Promise<TopicProduct[]> {
  if (ids.length === 0) return []
  const rows = await prisma.product.findMany({
    where: { id: { in: ids }, status: 'ACTIVE' },
    select: { id: true, slug: true, name: true, images: { orderBy: { position: 'asc' }, take: 1, select: { url: true } } },
  })
  const byId = new Map(rows.map((r) => [r.id, r]))
  return ids
    .map((id) => byId.get(id))
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p) => ({ id: p.id, slug: p.slug, name: p.name, image: p.images[0]?.url ?? null }))
}

export async function getTopicPage(slug: string, viewer: Viewer): Promise<TopicPage | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null
  const t = await prisma.knowledgeTopic.findFirst({ where: { slug, published: true } })
  if (!t) return null
  const c = card(t, viewer)
  if (!c.allowed) return { topic: { ...c, updatedAt: t.updatedAt }, body: null, products: [], videos: [] }
  const [products, videos] = await Promise.all([activeProducts(await targetsOf('TOPIC', t.id, 'PRODUCT')), videosFor('TOPIC', t.id, viewer)])
  return { topic: { ...c, updatedAt: t.updatedAt }, body: t.body, products, videos }
}

/** Published topics about a store product (shown on its synopsis page). */
export async function topicsForProduct(productId: string, viewer: Viewer): Promise<TopicCard[]> {
  const ids = await sourcesOf('TOPIC', 'PRODUCT', productId)
  if (ids.length === 0) return []
  const rows = await prisma.knowledgeTopic.findMany({ where: { id: { in: ids }, published: true } })
  const byId = new Map(rows.map((r) => [r.id, r]))
  return ids.map((id) => byId.get(id)).filter((t): t is KnowledgeTopic => !!t).map((t) => card(t, viewer))
}
