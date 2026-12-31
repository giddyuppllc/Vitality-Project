import { prisma } from '@/lib/prisma'
import { cached, invalidateTags, registerWarmer } from '@/lib/data-cache'
import { purgeEdgeHtml } from '@/lib/cloudflare-purge'
import {
  CONTENT_BLOCKS,
  contentBlock,
  contentDiff,
  contentFromStored,
  contentKey,
  type ContentValues,
} from '@/lib/site-content-defs'

/**
 * Store page copy (admin: /admin/content) — read and write side.
 *
 * Each block is one site_settings row `content:<blockId>` holding the fields
 * that differ from the block's defaults (lib/site-content-defs.ts). No row =
 * the shipped copy. The rows are the same for every visitor, so they are kept
 * in the shared data cache under SITE_CONTENT_TAG; a save invalidates it and
 * schedules an edge purge of the public pages, like the Settings page does.
 */
export const SITE_CONTENT_TAG = 'site-content'
const TTL_MS = 5 * 60_000
const STALE_MS = 24 * 60 * 60_000

type Rows = Record<string, string>

async function loadRows(): Promise<Rows> {
  const rows = await prisma.siteSetting.findMany({
    where: { key: { in: CONTENT_BLOCKS.map((b) => contentKey(b.id)) } },
    select: { key: true, value: true },
  })
  return Object.fromEntries(rows.map((r) => [r.key, r.value]))
}

async function rows(): Promise<Rows> {
  // `next build` prerenders without a database: the shipped copy.
  if (process.env.NEXT_PHASE === 'phase-production-build') return {}
  try {
    return await cached('site-content:rows', [SITE_CONTENT_TAG], TTL_MS, loadRows, { staleMs: STALE_MS })
  } catch (err) {
    // Never take a page down over its copy: fall back to the shipped text.
    console.error('[site-content] could not load page copy:', err)
    return {}
  }
}

registerWarmer(SITE_CONTENT_TAG, 'site-content', () => rows())

/** A block's live values (defaults merged with the saved edits). */
export async function getContent(id: string): Promise<ContentValues> {
  const block = contentBlock(id)
  if (!block) throw new Error(`Unknown content block ${id}`)
  return contentFromStored(block, (await rows())[contentKey(id)])
}

/** Several blocks at once, keyed by id. */
export async function getContents<T extends string>(ids: readonly T[]): Promise<Record<T, ContentValues>> {
  const r = await rows()
  const out = {} as Record<T, ContentValues>
  for (const id of ids) {
    const block = contentBlock(id)
    if (!block) throw new Error(`Unknown content block ${id}`)
    out[id] = contentFromStored(block, r[contentKey(id)])
  }
  return out
}

/** Every block, for the admin editor: live values and whether they are edited. */
export async function getContentAdmin(): Promise<Array<{ id: string; values: ContentValues; edited: string[]; updatedAt: string | null }>> {
  const stored = await prisma.siteSetting.findMany({
    where: { key: { in: CONTENT_BLOCKS.map((b) => contentKey(b.id)) } },
  })
  const byKey = new Map(stored.map((s) => [s.key, s]))
  return CONTENT_BLOCKS.map((b) => {
    const row = byKey.get(contentKey(b.id))
    const values = contentFromStored(b, row?.value)
    return { id: b.id, values, edited: Object.keys(contentDiff(b, values)), updatedAt: row?.updatedAt.toISOString() ?? null }
  })
}

export function invalidateSiteContent(): void {
  invalidateTags(SITE_CONTENT_TAG)
  purgeEdgeHtml('site-content')
}

/**
 * Store a block's (already cleaned) values. Only the fields that differ from
 * the defaults are kept; when nothing differs the row is removed, so the
 * block follows the shipped copy again. Returns the fields changed (for the
 * audit trail).
 */
export async function saveContent(id: string, values: ContentValues): Promise<{ before: ContentValues; after: ContentValues; changed: string[] }> {
  const block = contentBlock(id)
  if (!block) throw new Error(`Unknown content block ${id}`)
  const key = contentKey(id)
  const prev = await prisma.siteSetting.findUnique({ where: { key } })
  const before = contentFromStored(block, prev?.value)
  const diff = contentDiff(block, values)
  if (Object.keys(diff).length === 0) {
    await prisma.siteSetting.deleteMany({ where: { key } })
  } else {
    const value = JSON.stringify(diff)
    await prisma.siteSetting.upsert({ where: { key }, create: { key, value }, update: { value } })
  }
  invalidateSiteContent()
  const after = contentFromStored(block, Object.keys(diff).length ? JSON.stringify(diff) : null)
  const changed = block.fields.map((f) => f.key).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
  return { before, after, changed }
}
