import { prisma } from '@/lib/prisma'
import { cached, invalidateTags, registerWarmer } from '@/lib/data-cache'
import { TIER_BENEFITS_TAG } from '@/lib/tier-benefits'
import { getTierRewardSettings } from '@/lib/vip/rewards'
import { getVipSettings } from '@/lib/vip/settings'
import { getEarningRules } from '@/lib/vip/earning'
import { getLevelInclusions } from '@/lib/vip/levels'

/**
 * Everything the public clubhouse landing (src/app/vip/page.tsx) reads from
 * the database: the same for every visitor, so one cached entry instead of
 * six queries per view.
 *
 * Tier credits, the settings and the earning rules are invalidated at once by
 * their saves (tier-benefits / vip-public tags). The course, track and event
 * counts follow the Academy and Events editors within VIP_LANDING_TTL_MS
 * (they are marketing counts, "3 scheduled"), served stale-while-revalidate.
 */
export const VIP_PUBLIC_TAG = 'vip-public'
const VIP_LANDING_TTL_MS = 60_000
const VIP_LANDING_STALE_MS = 60 * 60_000

async function loadLandingData() {
  const [credits, settings, rules, courses, tracks, upcoming, inclusions] = await Promise.all([
    getTierRewardSettings(),
    getVipSettings(),
    getEarningRules(),
    prisma.vipCourse.findMany({ where: { published: true }, select: { minTier: true, purchaseOnly: true } }),
    prisma.vipTrack.findMany({
      where: { published: true, courses: { some: { published: true } } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { title: true },
    }),
    prisma.vipEvent.findMany({
      where: { published: true, cancelledAt: null, startsAt: { gte: new Date() } },
      select: { minTier: true, startsAt: true },
      take: 100,
    }),
    // What opens at each level (courses, monthly sessions, spaces, Team line).
    getLevelInclusions(),
  ])
  return { credits, settings, rules, courses, tracks, upcoming, inclusions }
}

export async function getVipLandingData() {
  const data = await cached('vip:landing', [TIER_BENEFITS_TAG, VIP_PUBLIC_TAG], VIP_LANDING_TTL_MS, loadLandingData, {
    staleMs: VIP_LANDING_STALE_MS,
  })
  // An event that started since the entry was loaded is no longer "upcoming".
  const now = Date.now()
  return { ...data, upcoming: data.upcoming.filter((e) => e.startsAt.getTime() >= now) }
}

/** After a save to the clubhouse settings shown on the landing. */
export function invalidateVipPublic(): void {
  invalidateTags(VIP_PUBLIC_TAG)
}

registerWarmer(VIP_PUBLIC_TAG, 'vip-landing', () => getVipLandingData())
