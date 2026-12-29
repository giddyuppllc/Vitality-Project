import type { PaidTier } from '@/lib/membership-tiers'
import { prisma } from '@/lib/prisma'

/**
 * Moving existing members of a tier to a new monthly rate (admin:
 * /admin/membership → save a tier with "also current members").
 *
 * A member's rate is locked on their membership row (monthlyPriceCents) when
 * they join. This never changes what they have already been invoiced for: the
 * new rate is parked on nextMonthlyPriceCents and the next renewal invoice
 * (cron membership-monthly) bills it, then makes it their rate. The member
 * sees a notice on their account's membership page from the moment it is set.
 *
 * Applies to ACTIVE and PAUSED members (PENDING_PAYMENT signups have an
 * invoice already raised at the price they signed up for). A member whose
 * rate already equals the new price has any parked change cleared.
 */
export const RATE_CHANGE_STATUSES = ['ACTIVE', 'PAUSED'] as const

export async function scheduleTierRateForExistingMembers(tier: PaidTier, newPriceCents: number) {
  const now = new Date()
  const [moved, cleared] = await prisma.$transaction([
    prisma.membership.updateMany({
      where: { tier, status: { in: [...RATE_CHANGE_STATUSES] }, monthlyPriceCents: { not: newPriceCents } },
      data: { nextMonthlyPriceCents: newPriceCents, nextPriceSetAt: now },
    }),
    prisma.membership.updateMany({
      where: { tier, status: { in: [...RATE_CHANGE_STATUSES] }, monthlyPriceCents: newPriceCents, nextMonthlyPriceCents: { not: null } },
      data: { nextMonthlyPriceCents: null, nextPriceSetAt: null },
    }),
  ])
  return { moved: moved.count, cleared: cleared.count }
}

/** Members of the tier the change would reach, and how many pay something else now. */
export async function existingMemberRateCounts(tier: PaidTier, newPriceCents: number) {
  const [all, differ] = await Promise.all([
    prisma.membership.count({ where: { tier, status: { in: [...RATE_CHANGE_STATUSES] } } }),
    prisma.membership.count({ where: { tier, status: { in: [...RATE_CHANGE_STATUSES] }, monthlyPriceCents: { not: newPriceCents } } }),
  ])
  return { all, differ }
}

/**
 * The amount the next renewal invoice bills, and the row update that goes
 * with raising it: a parked new rate becomes the member's rate.
 */
export function renewalAmount(m: { monthlyPriceCents: number; nextMonthlyPriceCents: number | null }, tierPriceCents: number) {
  if (m.nextMonthlyPriceCents != null && m.nextMonthlyPriceCents > 0) {
    return { amountCents: m.nextMonthlyPriceCents, promote: { monthlyPriceCents: m.nextMonthlyPriceCents, nextMonthlyPriceCents: null, nextPriceSetAt: null } }
  }
  return { amountCents: m.monthlyPriceCents > 0 ? m.monthlyPriceCents : tierPriceCents, promote: null }
}
