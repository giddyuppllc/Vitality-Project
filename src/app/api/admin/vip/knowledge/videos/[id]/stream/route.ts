import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { serveVideo } from '@/lib/vip/knowledge/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * GET /api/admin/vip/knowledge/videos/:id/stream — admin preview of a stored
 * video (published or not) on the admin host, where the members' stream
 * route does not answer. Range supported.
 */
async function handle(req: NextRequest, { params }: Ctx, head: boolean) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const { id } = await params
  const v = await prisma.knowledgeVideo.findUnique({ where: { id }, select: { storageKey: true, mimeType: true } })
  if (!v?.storageKey) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const res = await serveVideo(v.storageKey, {
    mimeType: v.mimeType || 'video/mp4',
    rangeHeader: req.headers.get('range'),
    ifRange: req.headers.get('if-range'),
    head,
  })
  return res ?? NextResponse.json({ error: 'Not found' }, { status: 404 })
}

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, ctx, false)
}

export async function HEAD(req: NextRequest, ctx: Ctx) {
  return handle(req, ctx, true)
}
