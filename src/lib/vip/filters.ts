import { prisma } from '@/lib/prisma'
import { setCustomTerms } from '@/lib/community-compliance'

/**
 * The team's own word list for the content filter (/admin/vip/filters).
 * Two lists in site_settings, one term per line:
 *   vip.filters.block   refused, the member edits and retries
 *   vip.filters.review  published and flagged to the moderation queue
 * They add to the built-in rules (lib/community-compliance.ts), never replace
 * them. Each server process re-reads them at most once a minute (on the
 * first clubhouse API call after that) and at once after a save, so a change
 * applies everywhere within a minute.
 */

export const FILTER_KEYS = { block: 'vip.filters.block', review: 'vip.filters.review' } as const
export const MAX_FILTER_TERMS = 200
export const MIN_TERM_CHARS = 2
export const MAX_TERM_CHARS = 60
const TTL_MS = 60_000

let loadedAt = 0
let loading: Promise<void> | null = null

export interface FilterTerms {
  block: string[]
  review: string[]
}

/** One term per line → trimmed, lower-cased, unique, within limits. */
export function cleanTerms(input: string | string[]): { ok: true; terms: string[] } | { ok: false; error: string } {
  const lines = (Array.isArray(input) ? input : input.split(/\r?\n/)).map((l) => l.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean)
  const out = [...new Set(lines)]
  const short = out.find((t) => t.length < MIN_TERM_CHARS)
  if (short) return { ok: false, error: `“${short}” is too short (at least ${MIN_TERM_CHARS} characters).` }
  const long = out.find((t) => t.length > MAX_TERM_CHARS)
  if (long) return { ok: false, error: `“${long.slice(0, 30)}…” is too long (up to ${MAX_TERM_CHARS} characters).` }
  if (out.length > MAX_FILTER_TERMS) return { ok: false, error: `Up to ${MAX_FILTER_TERMS} terms per list.` }
  return { ok: true, terms: out }
}

export async function getFilterTerms(): Promise<FilterTerms> {
  const rows = await prisma.siteSetting.findMany({ where: { key: { in: [FILTER_KEYS.block, FILTER_KEYS.review] } } })
  const read = (k: string) => (rows.find((r) => r.key === k)?.value ?? '').split('\n').filter(Boolean)
  return { block: read(FILTER_KEYS.block), review: read(FILTER_KEYS.review) }
}

export async function saveFilterTerms(terms: FilterTerms): Promise<void> {
  for (const [kind, key] of Object.entries(FILTER_KEYS) as Array<[keyof FilterTerms, string]>) {
    const value = terms[kind].join('\n')
    await prisma.siteSetting.upsert({ where: { key }, update: { value }, create: { key, value } })
  }
  setCustomTerms(terms)
  loadedAt = Date.now()
}

/** Load the lists into the filter if this process hasn't in the last minute. Never throws. */
export async function syncFilterTerms(force = false): Promise<void> {
  if (!force && Date.now() - loadedAt < TTL_MS) return
  loading ??= getFilterTerms()
    .then((t) => {
      setCustomTerms(t)
      loadedAt = Date.now()
    })
    .catch((e) => console.error('[vip/filters] load failed:', e))
    .finally(() => {
      loading = null
    })
  await loading
}
