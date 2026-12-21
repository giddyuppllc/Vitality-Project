import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'

/**
 * Affiliate click log for the owner (/admin/affiliates/clicks). Clicks are
 * written by lib/affiliate-tracking (every /r/<code> link) and
 * /api/affiliate/track; checkout-zelle flips `converted` on the visitor's
 * clicks when their order is attributed to the affiliate.
 */
export const CLICK_PAGE_SIZE = 100

export function clickFilters(sp: URLSearchParams | { get(k: string): string | null }) {
  const conv = sp.get('converted')
  const days = Number.parseInt(sp.get('days') ?? '', 10)
  return {
    affiliateId: sp.get('affiliateId') || null,
    converted: conv === 'yes' || conv === 'no' ? conv : null,
    days: [7, 30, 90, 365].includes(days) ? days : null,
  } as { affiliateId: string | null; converted: 'yes' | 'no' | null; days: number | null }
}

export function clickWhere(f: { affiliateId?: string | null; converted?: 'yes' | 'no' | null; days?: number | null }): Prisma.AffiliateClickWhereInput {
  const where: Prisma.AffiliateClickWhereInput = {}
  if (f.affiliateId) where.affiliateId = f.affiliateId
  if (f.converted === 'yes') where.converted = true
  if (f.converted === 'no') where.converted = false
  if (f.days) where.createdAt = { gte: new Date(Date.now() - f.days * 86_400_000) }
  return where
}

/** "/products/bpc-157" from a stored landing path or URL; null when unknown. */
export function landingOf(c: { landingPath: string | null }) {
  return c.landingPath || null
}

export async function clickStats(f: { affiliateId?: string | null; days?: number | null }) {
  const where = clickWhere(f)
  const [total, converted, sessions, landings] = await Promise.all([
    prisma.affiliateClick.count({ where }),
    prisma.affiliateClick.count({ where: { ...where, converted: true } }),
    prisma.affiliateClick.groupBy({ by: ['sessionId'], where }).then((r) => r.length),
    prisma.affiliateClick.groupBy({ by: ['landingPath'], where, _count: { _all: true } }),
  ])
  const topLandings = landings
    .map((l) => ({ path: l.landingPath ?? '(not recorded)', clicks: l._count._all }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 10)
  return { total, converted, uniqueVisitors: sessions, conversionRate: total ? converted / total : 0, topLandings }
}

export async function clicksByAffiliate(f: { days?: number | null }) {
  const where = clickWhere(f)
  const [all, conv] = await Promise.all([
    prisma.affiliateClick.groupBy({ by: ['affiliateId'], where, _count: { _all: true }, _max: { createdAt: true } }),
    prisma.affiliateClick.groupBy({ by: ['affiliateId'], where: { ...where, converted: true }, _count: { _all: true } }),
  ])
  const convMap = new Map(conv.map((c) => [c.affiliateId, c._count._all]))
  const affs = all.length
    ? await prisma.affiliate.findMany({
        where: { id: { in: all.map((a) => a.affiliateId) } },
        select: { id: true, code: true, user: { select: { name: true, email: true } } },
      })
    : []
  const affMap = new Map(affs.map((a) => [a.id, a]))
  return all
    .map((a) => {
      const aff = affMap.get(a.affiliateId)
      const converted = convMap.get(a.affiliateId) ?? 0
      return {
        affiliateId: a.affiliateId,
        code: aff?.code ?? '—',
        name: aff?.user.name ?? aff?.user.email ?? '—',
        clicks: a._count._all,
        converted,
        conversionRate: a._count._all ? converted / a._count._all : 0,
        lastClick: a._max.createdAt,
      }
    })
    .sort((a, b) => b.clicks - a.clicks)
}

export async function listClicks(f: { affiliateId?: string | null; converted?: 'yes' | 'no' | null; days?: number | null; page?: number }) {
  const where = clickWhere(f)
  const page = Math.max(1, f.page ?? 1)
  const [rows, matching] = await Promise.all([
    prisma.affiliateClick.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: CLICK_PAGE_SIZE,
      skip: (page - 1) * CLICK_PAGE_SIZE,
      select: {
        id: true, createdAt: true, referrer: true, landingPath: true, converted: true,
        affiliate: { select: { id: true, code: true } },
      },
    }),
    prisma.affiliateClick.count({ where }),
  ])
  return { rows, matching, page, pages: Math.max(1, Math.ceil(matching / CLICK_PAGE_SIZE)) }
}

export const CLICK_CSV_HEADERS = ['clicked_at', 'affiliate_code', 'landing_page', 'referrer', 'converted']

/** IP and user agent stay out of the export on purpose (personal data, not needed to judge an affiliate). */
export async function clicksCsv(f: { affiliateId?: string | null; converted?: 'yes' | 'no' | null; days?: number | null }) {
  const rows = await prisma.affiliateClick.findMany({
    where: clickWhere(f),
    orderBy: { createdAt: 'desc' },
    take: 50_000,
    select: { createdAt: true, referrer: true, landingPath: true, converted: true, affiliate: { select: { code: true } } },
  })
  return toCsv(
    rows.map((r) => ({
      clicked_at: r.createdAt.toISOString(),
      affiliate_code: r.affiliate.code,
      landing_page: r.landingPath ?? '',
      referrer: r.referrer ?? '',
      converted: r.converted ? 'yes' : 'no',
    })),
    CLICK_CSV_HEADERS,
  )
}
