import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { BODY_MAX, listInbox, setThreadStatus, teamReply } from '@/lib/vip/team-line'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'private, no-store' }

/** GET /api/admin/vip/team-line?filter=waiting|open|closed|all — the Team line inbox. */
export async function GET(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const f = req.nextUrl.searchParams.get('filter')
  const filter = f === 'open' || f === 'closed' || f === 'all' ? f : 'waiting'
  return NextResponse.json({ threads: await listInbox(filter) }, { headers: noStore })
}

const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('reply'), id: z.string().min(1).max(64), body: z.string().max(BODY_MAX * 2) }),
  z.object({ op: z.literal('close'), id: z.string().min(1).max(64) }),
  z.object({ op: z.literal('reopen'), id: z.string().min(1).max(64) }),
])

/** POST /api/admin/vip/team-line — reply (the member is notified), close or reopen. Audit-logged. */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const d = parsed.data
  const r = d.op === 'reply' ? await teamReply(gate.userId, d.id, d.body) : await setThreadStatus(gate.userId, d.id, d.op === 'close' ? 'CLOSED' : 'OPEN')
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true }, { headers: noStore })
}
