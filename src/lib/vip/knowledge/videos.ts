import type { KnowledgeVideo, MembershipTier, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { videoEmbed } from '../text'
import { canOpen } from './shared'
import { sourcesOf, type LinkTarget } from './links'

/** The video library (member side): what a viewer sees and how it plays. */

export interface Viewer {
  accessTier: MembershipTier
  isAdmin?: boolean
}

export type VideoPlayback =
  | { kind: 'file'; src: string; mimeType: string }
  | { kind: 'direct'; src: string }
  | { kind: 'iframe'; src: string }
  | { kind: 'link'; href: string }

export interface VideoCard {
  id: string
  title: string
  description: string
  posterUrl: string | null
  durationSeconds: number | null
  category: string | null
  tags: string[]
  minTier: MembershipTier
  allowed: boolean
  /** Only when allowed — locked items never carry a playable source. */
  playback: VideoPlayback | null
}

export const streamHref = (id: string) => `/api/vip/videos/${id}/stream`

const DIRECT_RE = /\.(mp4|webm|mov|m4v)(\?|#|$)/i

/** How a video plays: our own file (members-only stream), a direct https file, a YouTube/Vimeo embed, or a link. */
export function playbackFor(v: Pick<KnowledgeVideo, 'id' | 'source' | 'storageKey' | 'mimeType' | 'externalUrl'>): VideoPlayback | null {
  if (v.source === 'FILE') {
    return v.storageKey ? { kind: 'file', src: streamHref(v.id), mimeType: v.mimeType || 'video/mp4' } : null
  }
  if (!v.externalUrl) return null
  const embed = videoEmbed(v.externalUrl)
  if (!embed) return null
  if (embed.kind === 'iframe') return { kind: 'iframe', src: embed.src }
  if (embed.href.startsWith('https://') && DIRECT_RE.test(new URL(embed.href).pathname)) return { kind: 'direct', src: embed.href }
  return { kind: 'link', href: embed.href }
}

export function toCard(v: KnowledgeVideo, viewer: Viewer): VideoCard {
  const allowed = canOpen(v, viewer)
  return {
    id: v.id,
    title: v.title,
    description: v.description,
    posterUrl: v.posterUrl,
    durationSeconds: v.durationSeconds,
    category: v.category,
    tags: v.tags,
    minTier: v.minTier,
    allowed,
    playback: allowed ? playbackFor(v) : null,
  }
}

const ORDER: Prisma.KnowledgeVideoOrderByWithRelationInput[] = [{ sortOrder: 'asc' }, { publishedAt: 'desc' }, { createdAt: 'desc' }]

/** Is a stored video ready to show members? (published, and has something to play) */
const READY: Prisma.KnowledgeVideoWhereInput = {
  published: true,
  OR: [{ source: 'FILE', storageKey: { not: null } }, { source: 'URL', externalUrl: { not: null } }],
}

export async function listVideos(
  viewer: Viewer,
  filter: { q?: string; category?: string; tag?: string } = {},
): Promise<{ videos: VideoCard[]; categories: string[]; tags: string[] }> {
  const all = await prisma.knowledgeVideo.findMany({ where: READY, orderBy: ORDER, take: 500 })
  const q = (filter.q ?? '').trim().toLowerCase()
  const list = all.filter(
    (v) =>
      (!filter.category || v.category === filter.category) &&
      (!filter.tag || v.tags.includes(filter.tag)) &&
      (!q || [v.title, v.description, v.category ?? '', ...v.tags].some((s) => s.toLowerCase().includes(q))),
  )
  const categories = [...new Set(all.map((v) => v.category).filter((c): c is string => !!c))].sort()
  const tags = [...new Set(all.flatMap((v) => v.tags))].sort()
  return { videos: list.map((v) => toCard(v, viewer)), categories, tags }
}

export async function getVideo(id: string, viewer: Viewer): Promise<VideoCard | null> {
  if (!/^[a-z0-9]{10,40}$/i.test(id)) return null
  const v = await prisma.knowledgeVideo.findFirst({ where: { id, ...READY } })
  return v ? toCard(v, viewer) : null
}

/** Published videos linked to a product / topic / lesson, in the admin's order. */
export async function videosFor(target: LinkTarget, targetId: string, viewer: Viewer): Promise<VideoCard[]> {
  const ids = await sourcesOf('VIDEO', target, targetId)
  if (ids.length === 0) return []
  const rows = await prisma.knowledgeVideo.findMany({ where: { id: { in: ids }, ...READY } })
  const byId = new Map(rows.map((r) => [r.id, r]))
  return ids.map((id) => byId.get(id)).filter((v): v is KnowledgeVideo => !!v).map((v) => toCard(v, viewer))
}

/**
 * May this viewer stream the stored file? Published, a stored file, and the
 * viewer's level meets the video's (admins always).
 */
export async function streamableVideo(id: string, viewer: Viewer): Promise<{ storageKey: string; mimeType: string } | null> {
  if (!/^[a-z0-9]{10,40}$/i.test(id)) return null
  const v = await prisma.knowledgeVideo.findUnique({ where: { id } })
  if (!v || v.source !== 'FILE' || !v.storageKey) return null
  if (!viewer.isAdmin && (!v.published || !canOpen(v, viewer))) return null
  return { storageKey: v.storageKey, mimeType: v.mimeType || 'video/mp4' }
}
