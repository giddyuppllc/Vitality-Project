import { NextRequest, NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/vip/access'
import { putChunk } from '@/lib/vip/knowledge/uploads'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * PUT /api/admin/vip/knowledge/uploads/<uploadId>?offset=N — one chunk of a
 * video upload as the raw request body, streamed straight to disk.
 */
export async function PUT(req: NextRequest, { params }: Ctx) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const { id } = await params
  const offset = Number(req.nextUrl.searchParams.get('offset'))
  const r = await putChunk(id, offset, req.body)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(r)
}
