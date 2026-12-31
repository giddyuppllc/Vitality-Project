import { NextRequest } from 'next/server'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { streamableVideo } from '@/lib/vip/knowledge/videos'
import { serveVideo } from '@/lib/vip/knowledge/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * GET /api/vip/videos/:id/stream — a self-hosted library video, members only
 * and only at or above the video's level. Supports Range (206 Partial
 * Content) so the player can seek. Unknown and not-allowed both answer 404.
 */
async function handle(req: NextRequest, { params }: Ctx, head: boolean) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { id } = await params
  const v = await streamableVideo(id, gate.viewer)
  if (!v) return vipJson({ error: 'Not found' }, { status: 404 })
  const res = await serveVideo(v.storageKey, {
    mimeType: v.mimeType,
    rangeHeader: req.headers.get('range'),
    ifRange: req.headers.get('if-range'),
    head,
  })
  return res ?? vipJson({ error: 'Not found' }, { status: 404 })
}

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, ctx, false)
}

export async function HEAD(req: NextRequest, ctx: Ctx) {
  return handle(req, ctx, true)
}
