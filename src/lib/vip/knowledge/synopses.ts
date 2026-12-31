import type { KnowledgeSynopsis } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { jsonLines, jsonReferences, type Reference } from './shared'
import { topicsForProduct, type TopicCard } from './topics'
import { videosFor, type VideoCard, type Viewer } from './videos'

/**
 * Product synopses: one admin-written member summary per store product,
 * shown on the clubhouse library page for that product (/peptides/<slug>).
 * A field left empty falls back to the verified library entry for the same
 * slug, when there is one.
 */

export type SynopsisStatus = 'missing' | 'draft' | 'published'

export function synopsisStatus(s: Pick<KnowledgeSynopsis, 'published'> | null | undefined): SynopsisStatus {
  if (!s) return 'missing'
  return s.published ? 'published' : 'draft'
}

export interface SynopsisView {
  productId: string
  overview: string
  background: string
  researchAreas: string[]
  references: Reference[]
  lastReviewedAt: Date | null
}

export function toView(s: KnowledgeSynopsis): SynopsisView {
  return {
    productId: s.productId,
    overview: s.overview,
    background: s.background,
    researchAreas: jsonLines(s.researchAreas),
    references: jsonReferences(s.references),
    lastReviewedAt: s.lastReviewedAt,
  }
}

export interface ProductKnowledge {
  product: { id: string; slug: string; name: string; category: string | null; image: string | null }
  synopsis: SynopsisView | null
  topics: TopicCard[]
  videos: VideoCard[]
}

/** Everything the member page shows for one ACTIVE store product (published synopsis only). */
export async function productKnowledge(slug: string, viewer: Viewer): Promise<ProductKnowledge | null> {
  if (!/^[a-z0-9-]{1,120}$/i.test(slug)) return null
  const p = await prisma.product.findFirst({
    where: { slug, status: 'ACTIVE' },
    select: {
      id: true,
      slug: true,
      name: true,
      category: { select: { name: true } },
      images: { orderBy: { position: 'asc' }, take: 1, select: { url: true } },
    },
  })
  if (!p) return null
  const [s, topics, videos] = await Promise.all([
    prisma.knowledgeSynopsis.findUnique({ where: { productId: p.id } }),
    topicsForProduct(p.id, viewer),
    videosFor('PRODUCT', p.id, viewer),
  ])
  return {
    product: { id: p.id, slug: p.slug, name: p.name, category: p.category?.name ?? null, image: p.images[0]?.url ?? null },
    synopsis: s?.published ? toView(s) : null,
    topics,
    videos,
  }
}

/** ACTIVE products with a published synopsis — listed in the library even without a built-in entry. */
export async function publishedSynopsisProducts(): Promise<Array<{ slug: string; name: string; category: string | null; summary: string }>> {
  const syn = await prisma.knowledgeSynopsis.findMany({ where: { published: true }, select: { productId: true, overview: true } })
  if (syn.length === 0) return []
  const products = await prisma.product.findMany({
    where: { id: { in: syn.map((s) => s.productId) }, status: 'ACTIVE' },
    select: { id: true, slug: true, name: true, category: { select: { name: true } } },
  })
  const overview = new Map(syn.map((s) => [s.productId, s.overview]))
  return products
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category?.name ?? null, summary: firstSentence(overview.get(p.id) ?? '') }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The first sentence (or 180 chars) of an overview, for list cards. */
export function firstSentence(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim()
  const m = /^(.{20,220}?[.!?])(\s|$)/.exec(t)
  const s = m ? m[1] : t
  return s.length > 200 ? `${s.slice(0, 197).trimEnd()}…` : s
}

/** Admin: every ACTIVE store product with its synopsis status (gaps first). */
export async function synopsisStatusList(): Promise<
  Array<{ id: string; slug: string; name: string; category: string | null; status: SynopsisStatus; lastReviewedAt: Date | null; updatedAt: Date | null }>
> {
  const [products, synopses] = await Promise.all([
    prisma.product.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, slug: true, name: true, category: { select: { name: true } } },
      orderBy: { name: 'asc' },
    }),
    prisma.knowledgeSynopsis.findMany({ select: { productId: true, published: true, lastReviewedAt: true, updatedAt: true } }),
  ])
  const byProduct = new Map(synopses.map((s) => [s.productId, s]))
  const rank = { missing: 0, draft: 1, published: 2 } as const
  return products
    .map((p) => {
      const s = byProduct.get(p.id)
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        category: p.category?.name ?? null,
        status: synopsisStatus(s),
        lastReviewedAt: s?.lastReviewedAt ?? null,
        updatedAt: s?.updatedAt ?? null,
      }
    })
    .sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name))
}
