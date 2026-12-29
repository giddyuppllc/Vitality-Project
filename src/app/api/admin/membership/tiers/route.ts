import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { DEFAULT_TIER_PERKS, PAID_TIERS, TIER_BENEFITS, TIER_LABEL_MAX, TIER_PERKS_MAX, TIER_PERK_MAX_CHARS, TIER_TAGLINE_MAX } from '@/lib/membership-tiers'
import { existingMemberRateCounts, scheduleTierRateForExistingMembers } from '@/lib/admin/member-price-change'
import { getTierBenefits, saveTierBenefits, TierLabelError } from '@/lib/tier-benefits'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

/** GET — the live tier benefits and the defaults they started from. */
export async function GET() {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ tiers: await getTierBenefits(), defaults: TIER_BENEFITS, defaultPerks: DEFAULT_TIER_PERKS }, { headers: noStore })
}

const schema = z.object({
  tier: z.enum(PAID_TIERS),
  // Display name and tagline; omitted = keep the current ones.
  label: z.string().trim().min(1, 'Each tier needs a name.').max(TIER_LABEL_MAX, `Tier names are at most ${TIER_LABEL_MAX} characters.`).optional(),
  tagline: z.string().trim().max(TIER_TAGLINE_MAX).nullable().optional(),
  monthlyPriceCents: z.number().int().min(100).max(10_000_000),
  permanentDiscountPct: z.number().int().min(0).max(60),
  freePeptideCreditsPerPeriod: z.number().int().min(0).max(20),
  freeBacAndSyringes: z.boolean(),
  freeShipping: z.boolean(),
  monthlyCreditCents: z.number().int().min(0).max(1_000_000),
  pointsMultiplierPct: z.number().int().min(0).max(1000),
  supplyPerks: z.string().trim().max(500).nullable(),
  /** Membership-page perks, one per item; omitted = keep the current list. */
  perks: z.array(z.string().trim().max(TIER_PERK_MAX_CHARS, `Each perk is at most ${TIER_PERK_MAX_CHARS} characters.`)).max(TIER_PERKS_MAX, `At most ${TIER_PERKS_MAX} perks per tier.`).optional(),
  /**
   * Also move current members of the tier to the new monthly price, billed
   * from each member's next renewal (never the period already invoiced).
   * Default: new signups only.
   */
  applyPriceToExisting: z.boolean().optional(),
  active: z.boolean(),
})

/**
 * PUT — save one tier. Checkout, member prices, free shipping, the
 * membership page and new signups follow at once (cache invalidated).
 * Members already paying keep their locked monthly rate unless
 * applyPriceToExisting moves them (from their next renewal).
 */
export async function PUT(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  const { tier, applyPriceToExisting, ...input } = parsed.data
  const before = (await getTierBenefits())[tier]
  let after
  try {
    after = await saveTierBenefits(tier, input, admin.id)
  } catch (err) {
    if (err instanceof TierLabelError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'membership.tier.update', entityType: 'MembershipTier', entityId: tier, metadata: { before, after } })
  let existing: { moved: number; cleared: number } | null = null
  if (applyPriceToExisting) {
    existing = await scheduleTierRateForExistingMembers(tier, after.monthlyPriceCents)
    await logAudit({
      userId: admin.id,
      userEmail: admin.email,
      action: 'membership.tier.rate-change-existing',
      entityType: 'MembershipTier',
      entityId: tier,
      metadata: { newMonthlyPriceCents: after.monthlyPriceCents, ...existing, effective: 'next renewal invoice' },
    })
  }
  return NextResponse.json({ tier: after, tiers: await getTierBenefits(), existing }, { headers: noStore })
}

/** POST { tier, monthlyPriceCents } — how many current members a rate change would reach (for the confirm). */
export async function POST(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = z.object({ tier: z.enum(PAID_TIERS), monthlyPriceCents: z.number().int().min(100).max(10_000_000) }).safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  return NextResponse.json(await existingMemberRateCounts(parsed.data.tier, parsed.data.monthlyPriceCents), { headers: noStore })
}
