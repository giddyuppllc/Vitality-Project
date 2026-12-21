import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { listChatSessions } from '@/lib/admin/chat-transcripts'

export const dynamic = 'force-dynamic'

/** GET ?q=&from=YYYY-MM-DD&to=YYYY-MM-DD&page= — read-only transcript list. */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const page = Number.parseInt(sp.get('page') ?? '1', 10) || 1
  return NextResponse.json(await listChatSessions({ q: sp.get('q'), from: sp.get('from'), to: sp.get('to'), page }))
}
