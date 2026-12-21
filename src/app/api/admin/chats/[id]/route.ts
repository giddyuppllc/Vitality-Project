import { NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { getChatTranscript } from '@/lib/admin/chat-transcripts'

export const dynamic = 'force-dynamic'

/** GET — one transcript, oldest message first. Read-only. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const t = await getChatTranscript(id)
  if (!t) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(t)
}
