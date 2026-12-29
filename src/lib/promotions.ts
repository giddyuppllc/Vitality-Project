import type { MembershipTier, Promotion, PromotionItem } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { cached, invalidateTags } from '@/lib/data-cache'
import { purgeEdgeHtml } from '@/lib/cloudflare-purge'
import { NO_PROMO, type PromoPricing } from '@/lib/member-price'

/**
 * Time-boxed promotions (admin: /admin/membership → Promotions).
 *
 * WHO a promo reaches (audience):
 *   EVERYONE  every shopper, signed in or not (a GRANT reaches every ACTIVE member)
 *   MEMBERS   every ACTIVE member, any tier
 *   TIERS     ACTIVE members of the listed tiers
 * A promo is live when active, and startsAt <= now < endsAt.
 *
 * STACKING (per kind, independently):
 *   Live promos of one kind are taken highest priority first (ties: newest
 *   first). A promo that is NOT stackable applies only if it is the first one
 *   taken, and then it applies alone. Stackable promos combine, and the walk
 *   stops at the first non-stackable promo below them.
 *     PERCENT_OFF    combined percents add up (capped at 90%)
 *     FIXED_PRICE    of the selected promos, the lowest price for a size wins
 *     BONUS_POINTS   the extra parts add up (2× + 1.5× stacked = 2.5×)
 *     FREE_SHIPPING  any live promo gives free shipping
 *   Kinds always combine with each other and with member pricing: member
 *   price first, then a fixed promo price if lower, then the extra % off
 *   (lib/member-price promoUnitPrice). Discount codes stack on top, as before.
 *
 * GRANT promos never touch checkout: the admin runs them (preview, then
 * apply) and each member gets the grant once, ever (lib/admin/account-adjust).
 *
 * The same resolved PromoPricing drives the price tags (/api/membership/pricing)
 * and the charge (lib/pricing computeCartTotal), so display == charge.
 */
export const PROMOTIONS_TAG = 'promotions'
const TTL_MS = 60_000
export const MAX_PROMO_PCT = 90

export type PromotionWithItems = Promotion & { items: PromotionItem[] }

/** Every active promo that has not ended yet (shared; same for every visitor). */
export function loadLivePromotions(): Promise<PromotionWithItems[]> {
  return cached('promotions:live', [PROMOTIONS_TAG], TTL_MS, () =>
    prisma.promotion.findMany({
      where: { active: true, endsAt: { gt: new Date() } },
      include: { items: true },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    }),
  )
}

export function invalidatePromotions(): void {
  invalidateTags(PROMOTIONS_TAG)
  // The store banner (bannerText) is in page HTML.
  purgeEdgeHtml('promotions')
}

/**
 * The store-wide banner: the highest-priority live EVERYONE promotion with
 * banner text, or null. Same for every visitor.
 */
export async function liveBanner(now = new Date()): Promise<{ text: string; endsAt: Date } | null> {
  const p = (await loadLivePromotions()).find((x) => isLive(x, now) && x.audience === 'EVERYONE' && x.bannerText && x.bannerText.trim())
  return p ? { text: p.bannerText!.trim(), endsAt: p.endsAt } : null
}

export function isLive(p: Pick<Promotion, 'active' | 'startsAt' | 'endsAt'>, now = new Date()): boolean {
  return p.active && p.startsAt <= now && now < p.endsAt
}

/** Does this promo reach a shopper whose ACTIVE tier is `tier` (NONE = not a member)? */
export function reaches(p: Pick<Promotion, 'audience' | 'tiers'>, tier: MembershipTier): boolean {
  if (p.audience === 'EVERYONE') return true
  if (tier === 'NONE') return false
  if (p.audience === 'MEMBERS') return true
  return p.tiers.includes(tier)
}

/** The stacking walk (see header). Input order does not matter. */
export function stackSelect<T extends Pick<Promotion, 'priority' | 'stackable' | 'createdAt'>>(promos: T[]): T[] {
  const sorted = [...promos].sort((a, b) => b.priority - a.priority || b.createdAt.getTime() - a.createdAt.getTime())
  const out: T[] = []
  for (const p of sorted) {
    if (!p.stackable) {
      if (out.length === 0) out.push(p)
      break
    }
    out.push(p)
  }
  return out
}

/** Resolve the promotions for one shopper into the numbers pricing needs. Pure. */
export function resolvePromoPricing(promos: PromotionWithItems[], tier: MembershipTier, now = new Date()): PromoPricing {
  const mine = promos.filter((p) => isLive(p, now) && reaches(p, tier))
  if (mine.length === 0) return NO_PROMO
  const of = (k: Promotion['kind']) => stackSelect(mine.filter((p) => p.kind === k))
  const pct = of('PERCENT_OFF')
  const fixedPromos = of('FIXED_PRICE')
  const bonus = of('BONUS_POINTS')
  const ship = mine.filter((p) => p.kind === 'FREE_SHIPPING')

  const fixed: Record<string, number> = {}
  for (const p of fixedPromos) {
    for (const it of p.items) {
      if (it.priceCents <= 0) continue
      const k = `${it.productId}:${it.variantKey}`
      if (fixed[k] === undefined || it.priceCents < fixed[k]) fixed[k] = it.priceCents
    }
  }
  const extraPct = Math.min(MAX_PROMO_PCT, pct.reduce((s, p) => s + Math.max(0, p.percentOff ?? 0), 0))
  const pointsMultiplierPct = 100 + bonus.reduce((s, p) => s + Math.max(0, (p.pointsMultiplierPct ?? 100) - 100), 0)
  const used = [...pct, ...fixedPromos, ...bonus, ...ship.slice(0, 1)]
  return {
    extraPct,
    fixed,
    freeShipping: ship.length > 0,
    pointsMultiplierPct,
    labels: [...new Set(used.map((p) => p.name))],
  }
}

/** Live promotions for a shopper with this ACTIVE tier (NONE for guests and non-members). */
export async function getPromoPricing(tier: MembershipTier): Promise<PromoPricing> {
  return resolvePromoPricing(await loadLivePromotions(), tier)
}
