import library from '@/content/peptide-library.json'
import { getProductsBySlugs } from '@/lib/catalog'
import { getTierBenefits } from '@/lib/tier-benefits'
import { getPromoPricing } from '@/lib/promotions'
import { memberDisplay } from '@/lib/member-price'
import type { MembershipTier } from '@prisma/client'

/**
 * The clubhouse peptide library: research summaries (src/content/
 * peptide-library.json — every citation verified against PubMed) joined to
 * the live store product of the same slug for the member's price and a link.
 */
export type Evidence = 'in vitro' | 'animal' | 'early human' | 'clinical trials'
export interface PeptideEntry {
  slug: string
  name: string
  alsoKnownAs: string[]
  category: string
  oneLiner: string
  overview: string
  uniqueFacts: string[]
  researchAreas: { area: string; summary: string; evidence: Evidence }[]
  researchStatus: string
  citations: { pmid: string; title: string; journal: string; year: number }[]
}

export const PEPTIDES: PeptideEntry[] = (library as PeptideEntry[]).slice().sort((a, b) => a.name.localeCompare(b.name))
export const PEPTIDE_CATEGORIES = [...new Set(PEPTIDES.map((p) => p.category))].sort()
export const peptideBySlug = (slug: string) => PEPTIDES.find((p) => p.slug === slug) ?? null

/** Deterministic shuffle so a member's picks are stable for the day. */
function seeded(seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

/** `n` library entries for this member today (different member/day → different set). */
export function dailyPicks(userId: string, n = 5, now = new Date()): PeptideEntry[] {
  const rand = seeded(`${userId}:${now.toISOString().slice(0, 10)}`)
  const a = PEPTIDES.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.slice(0, n)
}

export interface StoreOffer {
  slug: string
  image: string | null
  sizes: string[]
  list: number
  member: number
  isMember: boolean
}

/** Live store prices for these slugs, as this member would pay them. */
export async function storeOffers(slugs: string[], accessTier: MembershipTier): Promise<Map<string, StoreOffer>> {
  // Public price data from the shared catalogue snapshot (lib/catalog —
  // invalidated by every product/price/stock write); the member's own price
  // is worked out below, per viewer, never cached.
  const products = await getProductsBySlugs(slugs)
  const isMember = accessTier !== 'NONE'
  const [tiers, promo] = await Promise.all([getTierBenefits(), getPromoPricing(accessTier)])
  const pricing = { isMember, discountPct: tiers[accessTier].permanentDiscountPct, promo }
  const out = new Map<string, StoreOffer>()
  for (const p of products) {
    const pair = memberDisplay(p, pricing)
    if (!pair) continue
    out.set(p.slug, {
      slug: p.slug,
      image: p.image,
      sizes: p.variants.filter((v) => v.price > 0).map((v) => v.name),
      list: pair.list,
      member: pair.member,
      isMember,
    })
  }
  return out
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'

/** Store images live on .global (the clubhouse host serves none of public/). */
export const storeImage = (url: string | null) =>
  url ? (url.startsWith('http') ? url : `${APP_URL}${url}`) : `${APP_URL}/products/vial-default-600.png`

/** Signed-in hand-off to the store page (same account, member prices). */
export const shopHref = (slug: string) => `/api/vip/shop?to=${encodeURIComponent(`/products/${slug}`)}`

/**
 * The research library as plain entries for notifications (the weekly
 * "what's new" email links each new entry). Names and one-liners only.
 */
export function researchLibraryIndex(): Array<{ slug: string; name: string; summary: string; href: string }> {
  return PEPTIDES.map((p) => ({ slug: p.slug, name: p.name, summary: p.oneLiner, href: `/peptides/${p.slug}` }))
}

export const RESEARCH_LIBRARY_HREF = '/peptides'
