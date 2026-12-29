import { prisma } from '@/lib/prisma'

/**
 * Clubhouse Supplies (vip/supplies): lab-hygiene, safe-handling and
 * sharps-disposal supplies, each linked to the owner's Amazon affiliate
 * listing. Nothing is sold on the clubhouse; the store's research compounds
 * live on vitalityproject.global only.
 *
 * Copy rule for this surface: lab hygiene, sterile technique for research
 * handling and safe disposal only. Never use on a person, never amounts or
 * administration (test/vip/seed-and-copy.test.ts, SUPPLIES_SURFACE).
 */

export const SUPPLY_CATEGORIES = [
  { key: 'DISPENSING', label: 'Syringes & dispensing', blurb: 'Sterile, single-use, graduated for accurate small-volume transfers.' },
  { key: 'SURFACE_PREP', label: 'Surface & skin prep', blurb: 'Alcohol pads for wiping stoppers, tools and work surfaces.' },
  { key: 'SHARPS', label: 'Sharps disposal', blurb: 'Puncture-resistant containers so used sharps never reach the trash.' },
  { key: 'DILUENTS', label: 'Reconstitution supplies', blurb: 'Sterile diluents and mixing supplies for the bench.' },
  { key: 'STORAGE', label: 'Storage', blurb: 'Clean, labelled, temperature-appropriate storage.' },
] as const

export type SupplyCategory = (typeof SUPPLY_CATEGORIES)[number]['key']
export const SUPPLY_CATEGORY_KEYS = SUPPLY_CATEGORIES.map((c) => c.key) as unknown as readonly [SupplyCategory, ...SupplyCategory[]]

export function supplyCategoryLabel(key: string): string {
  return SUPPLY_CATEGORIES.find((c) => c.key === key)?.label ?? key
}

/** rel for every outbound affiliate link (Google: paid links are rel="sponsored"). */
export const AFFILIATE_REL = 'sponsored nofollow noopener'

export const AFFILIATE_DISCLOSURE = 'As an Amazon Associate we may earn from qualifying purchases.'

export const SUPPLIES_COPY = {
  title: 'Sanitary & research supplies',
  intro:
    'The clean-bench basics, picked by the team: sterile single-use supplies, surface prep and safe sharps disposal. Each one links to its listing on Amazon.',
  notice: {
    title: 'Research use only',
    points: [
      'Products sold at vitalityproject.global are for research use only and are not intended for human consumption.',
      'These supplies are listed for laboratory hygiene, safe handling and safe disposal of research materials.',
      'Nothing here is medical advice or instructions for use. Follow the manufacturer’s labelling and your local disposal rules.',
    ],
  },
  /** `tiers`: the live names of the tiers that include free BAC water + syringes ("Plus and Premium"). */
  memberFreebies: (tiers: string) => `${tiers} members still receive bacteriostatic water and syringes free with every store order.`,
  buy: 'On Amazon',
  empty: 'No supplies are listed right now. Items the team adds appear here with a link to their listing.',
  learn: 'New to clean technique? Read the research hygiene guides',
} as const

/** Images must be clubhouse uploads (/api/admin/vip/images); never a hotlinked store photo. */
export function isUploadedImage(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^\/api\/vip\/media\/[\w./-]+$/.test(url) && !url.includes('..')
}

export interface SupplyItem {
  id: string
  name: string
  category: string
  description: string
  affiliateUrl: string | null
  imageUrl: string | null
  sortOrder: number
}

export interface SupplyGroup {
  key: string
  label: string
  blurb: string
  items: SupplyItem[]
}

/** Groups items in category order (known categories first, then anything else); empty groups dropped. */
export function groupSupplies(items: SupplyItem[]): SupplyGroup[] {
  const known = SUPPLY_CATEGORIES.map((c) => ({ key: c.key as string, label: c.label as string, blurb: c.blurb as string }))
  const extra = [...new Set(items.map((i) => i.category))].filter((k) => !known.some((c) => c.key === k)).map((k) => ({ key: k, label: k, blurb: '' }))
  return [...known, ...extra]
    .map((c) => ({ ...c, items: items.filter((i) => i.category === c.key).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)) }))
    .filter((g) => g.items.length > 0)
}

export async function listActiveSupplies(): Promise<SupplyItem[]> {
  return prisma.vipSupply.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, name: true, category: true, description: true, affiliateUrl: true, imageUrl: true, sortOrder: true },
  })
}
