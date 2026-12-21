import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { votePoll } from '@/lib/vip/polls'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const schema = z.object({ optionId: z.string().min(1).max(64).nullable() })

/**
 * POST /api/vip/posts/:id/poll {optionId} — vote in the post's poll, move the
 * vote, or take it back (optionId null). Returns the poll with results.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const wait = memberRateLimit(req, 'poll', gate.viewer.userId)
  if (wait) return vipJson({ error: 'Slow down a little.', retryAfter: wait }, { status: 429 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Invalid vote' }, { status: 400 })
  const { id } = await params
  const r = await votePoll(gate.viewer, id, parsed.data.optionId)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true, poll: r.poll })
}
