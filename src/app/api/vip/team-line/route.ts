import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { BODY_MAX, SUBJECT_MAX, listMemberThreads, startThread, teamLineAccess } from '@/lib/vip/team-line'

export const dynamic = 'force-dynamic'

/**
 * GET /api/vip/team-line — the member's Team line conversations, and whether
 * their level opens the Team line. Member gate (not community): a member
 * paused from the community can still reach the team.
 */
export async function GET() {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const [{ open }, threads] = await Promise.all([teamLineAccess(gate.viewer), listMemberThreads(gate.viewer.userId)])
  return vipJson({ open, threads })
}

const schema = z.object({ subject: z.string().max(SUBJECT_MAX * 2), body: z.string().max(BODY_MAX * 2) })

/** POST /api/vip/team-line {subject, body} — start a conversation with the team (level-gated). */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const wait = memberRateLimit(req, 'teamline', gate.viewer.userId)
  if (wait) return vipJson({ error: 'Too many messages. Try again shortly.', retryAfter: wait }, { status: 429 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Add a subject and a message.' }, { status: 400 })
  const r = await startThread(gate.viewer, parsed.data.subject, parsed.data.body)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true, id: r.id }, { status: 201 })
}
