import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { PAID_TIERS, TIER_BENEFITS, TIER_LABEL_MAX, TIER_TAGLINE_MAX } from '@/lib/membership-tiers'
import { getTierBenefits, saveTierBenefits, TierLabelError } from '@/lib/tier-benefits'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

/** GET — the live tier benefits and the defaults they started from. */
export async function GET() {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ tiers: await getTierBenefits(), defaults: TIER_BENEFITS }, { headers: noStore })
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
  active: z.boolean(),
})

/**
 * PUT — save one tier. Checkout, member prices, free shipping, the
 * membership page and new signups follow at once (cache invalidated).
 * Members already paying keep their locked monthly rate.
 */
export async function PUT(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  const { tier, ...input } = parsed.data
  const before = (await getTierBenefits())[tier]
  let after
  try {
    after = await saveTierBenefits(tier, input, admin.id)
  } catch (err) {
    if (err instanceof TierLabelError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'membership.tier.update', entityType: 'MembershipTier', entityId: tier, metadata: { before, after } })
  return NextResponse.json({ tier: after, tiers: await getTierBenefits() }, { headers: noStore })
}
