import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { BODY_MAX, getMemberThread, memberReply } from '@/lib/vip/team-line'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/vip/team-line/:id — one of the member's own conversations (anyone else's is a 404); reading marks the team's replies read. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { id } = await params
  const thread = await getMemberThread(gate.viewer.userId, id, { markRead: true })
  if (!thread) return vipJson({ error: 'Not found' }, { status: 404 })
  return vipJson({ thread })
}

const schema = z.object({ body: z.string().max(BODY_MAX * 2) })

/** POST /api/vip/team-line/:id {body} — reply in the member's own conversation (reopens a closed one). */
export async function POST(req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const wait = memberRateLimit(req, 'teamline', gate.viewer.userId)
  if (wait) return vipJson({ error: 'Too many messages. Try again shortly.', retryAfter: wait }, { status: 429 })
  const { id } = await params
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Write a message first.' }, { status: 400 })
  const r = await memberReply(gate.viewer, id, parsed.data.body)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true }, { status: 201 })
}
