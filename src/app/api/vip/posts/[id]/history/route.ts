import { NextRequest } from 'next/server'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { postHistory } from '@/lib/vip/post-history'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/vip/posts/:id/history — earlier versions of an edited post (same visibility as the post). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const { id } = await params
  const h = await postHistory(gate.viewer, id)
  if (!h) return vipJson({ error: 'Not found' }, { status: 404 })
  return vipJson(h)
}
