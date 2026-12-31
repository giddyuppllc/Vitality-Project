import type { MembershipTier } from '@prisma/client'
import { tierAllows } from '../access'

/**
 * Small pure helpers shared by synopses, research topics and the video
 * library (admin forms, APIs and member pages).
 */

/** Lower-case, trimmed, de-duplicated tags (max 20, 40 chars each). */
export function cleanTags(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : []
  const out: string[] = []
  for (const t of raw) {
    if (typeof t !== 'string') continue
    const v = t.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40)
    if (v && !out.includes(v)) out.push(v)
    if (out.length >= 20) break
  }
  return out
}

export function slugify(s: string): string {
  return s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export interface Reference {
  title: string
  url: string
}

const DOI_RE = /^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i

/**
 * A reference link as typed by the admin → a safe https URL, or null.
 * Accepts https links and DOIs ("10.1000/xyz", "doi:10.1000/xyz",
 * "https://doi.org/10.1000/xyz").
 */
export function referenceUrl(raw: string): string | null {
  const v = raw.trim()
  const doi = DOI_RE.exec(v)
  if (doi) return `https://doi.org/${doi[1]}`
  try {
    const u = new URL(v)
    return u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/** Clean an admin-entered reference list (drops rows without a usable link). */
export function cleanReferences(input: unknown): Reference[] {
  if (!Array.isArray(input)) return []
  const out: Reference[] = []
  for (const r of input) {
    if (!r || typeof r !== 'object') continue
    const title = String((r as { title?: unknown }).title ?? '').trim().slice(0, 300)
    const url = referenceUrl(String((r as { url?: unknown }).url ?? ''))
    if (!url) continue
    out.push({ title: title || url, url })
    if (out.length >= 60) break
  }
  return out
}

export function cleanLines(input: unknown, max = 40, len = 300): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split('\n') : []
  return raw
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim().slice(0, len))
    .filter(Boolean)
    .slice(0, max)
}

/** Read a Json column that should hold string[]. */
export function jsonLines(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

/** Read a Json column that should hold Reference[]. */
export function jsonReferences(v: unknown): Reference[] {
  return cleanReferences(v)
}

/** 754 → "12:34", 3723 → "1:02:03". */
export function formatDuration(seconds: number | null | undefined): string | null {
  if (!seconds || seconds <= 0) return null
  const s = Math.round(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** "12:34" / "1:02:03" / "754" → seconds, or null. */
export function parseDuration(v: string | number | null | undefined): number | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v) : null
  const parts = v.trim().split(':').map((p) => p.trim())
  if (parts.some((p) => !/^\d+$/.test(p)) || parts.length > 3) return null
  const n = parts.reduce((acc, p) => acc * 60 + Number(p), 0)
  return n > 0 ? n : null
}

export type PaidTier = 'CLUB' | 'PLUS' | 'PREMIUM'

/** May a viewer on `accessTier` open an item gated at `minTier`? */
export function canOpen(item: { minTier: MembershipTier }, viewer: { accessTier: MembershipTier; isAdmin?: boolean }): boolean {
  return !!viewer.isAdmin || tierAllows(viewer.accessTier, item.minTier)
}
