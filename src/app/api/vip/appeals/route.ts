import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { fileAppeal, listNotices } from '@/lib/vip/moderation'

export const dynamic = 'force-dynamic'

/** GET /api/vip/appeals — the viewer's moderation notices (newest first). */
export async function GET() {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  return vipJson({ notices: await listNotices(gate.viewer.userId) })
}

const schema = z.object({ actionId: z.string().max(64), text: z.string().trim().min(10).max(2000) })

/**
 * POST /api/vip/appeals {actionId, text} — appeal a decision once, within 30
 * days. Member gate: a suspended member must be able to appeal.
 */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const wait = memberRateLimit(req, 'appeal', gate.viewer.userId)
  if (wait) return vipJson({ error: 'Too many requests. Try again later.', retryAfter: wait }, { status: 429 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Tell the team why in a sentence or two (10+ characters).' }, { status: 400 })
  const r = await fileAppeal(gate.viewer.userId, parsed.data.actionId, parsed.data.text)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true }, { status: 201 })
}
