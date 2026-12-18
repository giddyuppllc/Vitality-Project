import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { deleteCommunityData, pauseProfile, resumeProfile } from '@/lib/vip/account'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pause') }),
  z.object({ action: z.literal('resume') }),
  // Typed confirmation, so a stray request can't erase anything.
  z.object({ action: z.literal('delete'), confirm: z.literal('DELETE') }),
])

/**
 * POST /api/vip/account {action: pause | resume | delete} — the member's own
 * community profile (lib/vip/account.ts). Member gate (a paused member must
 * be able to come back); suspended members can only resume.
 */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { viewer } = gate
  const wait = memberRateLimit(req, 'account', viewer.userId)
  if (wait) return vipJson({ error: 'Too many changes. Try again later.', retryAfter: wait }, { status: 429 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Type DELETE to confirm.' }, { status: 400 })
  const a = parsed.data
  const r = a.action === 'pause' ? await pauseProfile(viewer) : a.action === 'resume' ? await resumeProfile(viewer) : await deleteCommunityData(viewer)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  await logAudit({ userId: viewer.userId, userEmail: viewer.email, action: `vip.account.${a.action}`, entityType: 'VipProfile', entityId: viewer.userId })
  return vipJson(r)
}
