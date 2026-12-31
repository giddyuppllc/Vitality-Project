import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { parseAdmin } from '@/lib/vip/fitness/admin-api'
import { abortUpload, completeUpload, initUpload, uploadStatus } from '@/lib/vip/knowledge/uploads'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const id = z.string().min(1).max(64)
const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('init'), fileName: z.string().trim().min(1).max(255), sizeBytes: z.number().int().positive() }),
  z.object({ op: z.literal('complete'), uploadId: id }),
  z.object({ op: z.literal('abort'), uploadId: id }),
])

/**
 * Chunked video uploads for the knowledge video library.
 *   POST {op:'init', fileName, sizeBytes}  → { uploadId, chunkBytes }
 *   PUT  /uploads/<uploadId>?offset=N      raw bytes (one chunk)
 *   POST {op:'complete', uploadId}         → { upload } (content checked)
 *   POST {op:'abort', uploadId}
 *   GET  ?id=<uploadId>                     → bytes received so far (resume)
 */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = await parseAdmin(req, schema)
  if ('error' in parsed) return parsed.error
  const d = parsed.data
  if (d.op === 'init') {
    const r = await initUpload(d.fileName, d.sizeBytes, gate.userId)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json(r, { status: 201 })
  }
  if (d.op === 'complete') {
    const r = await completeUpload(d.uploadId)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    await logAudit({ userId: gate.userId, action: 'vip.knowledge.video.upload', entityType: 'KnowledgeUpload', entityId: r.upload.id, metadata: { fileName: r.upload.fileName, sizeBytes: r.upload.sizeBytes } })
    return NextResponse.json(r)
  }
  const gone = await abortUpload(d.uploadId)
  return NextResponse.json({ ok: gone }, { status: gone ? 200 : 404 })
}

export async function GET(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const s = await uploadStatus(req.nextUrl.searchParams.get('id') ?? '')
  if (!s) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(s)
}
