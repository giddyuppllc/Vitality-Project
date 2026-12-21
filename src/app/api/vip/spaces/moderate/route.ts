import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { moderateSpacePost } from '@/lib/vip/spaces'

export const dynamic = 'force-dynamic'

const schema = z.object({ postId: z.string().min(1).max(64), action: z.enum(['hide', 'restore']) })

/** POST /api/vip/spaces/moderate {postId, action} — a space moderator hides or restores a post in their space. */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const wait = memberRateLimit(req, 'moderation', gate.viewer.userId)
  if (wait) return vipJson({ error: 'Slow down a little.', retryAfter: wait }, { status: 429 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Invalid request' }, { status: 400 })
  const r = await moderateSpacePost(gate.viewer, parsed.data.postId, parsed.data.action)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true })
}
