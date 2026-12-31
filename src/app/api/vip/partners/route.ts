import { NextRequest } from 'next/server'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { listPartnerNetwork } from '@/lib/vip/partner-network'

export const dynamic = 'force-dynamic'

/** GET /api/vip/partners?q=&category= — the participating-partner directory for the member's level. */
export async function GET(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const sp = req.nextUrl.searchParams
  const data = await listPartnerNetwork(gate.viewer.accessTier, { q: sp.get('q')?.slice(0, 100), category: sp.get('category')?.slice(0, 80) })
  return vipJson(data)
}
