import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getMemberPricing } from '@/lib/membership'
import { NON_MEMBER } from '@/lib/member-price'
import { resolveTenantFromHost } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

/**
 * GET /api/membership/pricing — the signed-in shopper's member pricing
 * ({ isMember, discountPct, tierLabel }) for the store's price tags.
 *
 * The store pages are the same for every shopper (their catalogue data is
 * cached, lib/catalog), so the one per-user fact on them — "this shopper is a
 * member" — is fetched here by components/store/member-pricing.tsx. Private,
 * never cached. A tenant (gym subdomain) storefront shows regular prices, as
 * the store layout always did.
 */
export async function GET(req: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
  const tenant = resolveTenantFromHost(req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '')
  if (tenant.tenantSlug && !tenant.isReserved) return NextResponse.json(NON_MEMBER, { headers })
  const session = await getServerSession(authOptions)
  return NextResponse.json(await getMemberPricing(session?.user?.id), { headers })
}
