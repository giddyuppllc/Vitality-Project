import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { sendInvite } from '@/lib/vip/invites'

export const dynamic = 'force-dynamic'

const schema = z.object({ email: z.string().max(254) })

/**
 * POST /api/vip/invites {email} — email a friend the member's invite link
 * (lib/vip/invites.ts: switched off by default, one per address per 30 days).
 */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const wait = memberRateLimit(req, 'invite', gate.viewer.userId)
  if (wait) return vipJson({ error: 'You’re sending invites quickly. Try again a little later.', retryAfter: wait }, { status: 429 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Enter a valid email address.' }, { status: 400 })
  const r = await sendInvite(gate.viewer, parsed.data.email)
  if (!r.ok) return vipJson({ error: r.error, code: r.code }, { status: r.status })
  return vipJson({ ok: true, message: r.message })
}
