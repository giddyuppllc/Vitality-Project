import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'

/**
 * "Ship to my region" signups (ShippingRegionInterest, from the checkout
 * banner when a shopper's country/state isn't served). Shown on
 * /admin/shipping?tab=interest so the owner can see where demand is.
 */
export function regionLabel(country: string, state: string | null) {
  return state ? `${country} · ${state}` : country
}

export async function regionInterestSummary() {
  const [byRegion, total, uniqueEmails] = await Promise.all([
    prisma.shippingRegionInterest.groupBy({
      by: ['country', 'state'],
      _count: { _all: true },
      _max: { createdAt: true },
    }),
    prisma.shippingRegionInterest.count(),
    prisma.shippingRegionInterest.groupBy({ by: ['email'] }).then((r) => r.length),
  ])
  const regions = byRegion
    .map((r) => ({
      country: r.country,
      state: r.state,
      label: regionLabel(r.country, r.state),
      count: r._count._all,
      latest: r._max.createdAt,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  return { total, uniqueEmails, regions }
}

export async function listRegionInterest(f: { country?: string | null; take?: number } = {}) {
  return prisma.shippingRegionInterest.findMany({
    where: f.country ? { country: f.country.toUpperCase() } : undefined,
    orderBy: { createdAt: 'desc' },
    take: f.take ?? 500,
    select: { id: true, email: true, country: true, state: true, source: true, createdAt: true },
  })
}

export const REGION_CSV_HEADERS = ['email', 'country', 'state', 'source', 'signed_up_at']

export async function regionInterestCsv(f: { country?: string | null } = {}) {
  const rows = await prisma.shippingRegionInterest.findMany({
    where: f.country ? { country: f.country.toUpperCase() } : undefined,
    orderBy: { createdAt: 'desc' },
  })
  return toCsv(
    rows.map((r) => ({
      email: r.email,
      country: r.country,
      state: r.state ?? '',
      source: r.source ?? '',
      signed_up_at: r.createdAt.toISOString(),
    })),
    REGION_CSV_HEADERS,
  )
}
