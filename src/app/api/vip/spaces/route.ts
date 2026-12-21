import { requireVipApi, vipJson } from '@/lib/vip/access'
import { listSpaceCards } from '@/lib/vip/spaces'

export const dynamic = 'force-dynamic'

/** GET /api/vip/spaces — every space with the viewer's membership. */
export async function GET() {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  return vipJson({ spaces: await listSpaceCards(gate.viewer) })
}
