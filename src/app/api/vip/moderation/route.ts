import { NextRequest } from 'next/server'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { applyModeration, moderationSchema } from '@/lib/vip/moderation'

export const dynamic = 'force-dynamic'

/**
 * POST /api/vip/moderation — the moderator menu inside the clubhouse (the
 * .global admin API is not served on the .vip host). Team accounts only;
 * anyone else gets the same 404 as a missing route. Same actions and audit
 * trail as /api/admin/vip/moderation.
 */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  if (!gate.viewer.isAdmin) return vipJson({ error: 'Not found' }, { status: 404 })
  const parsed = moderationSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const r = await applyModeration(gate.viewer.userId, parsed.data)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true })
}
