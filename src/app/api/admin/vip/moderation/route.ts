import { NextRequest, NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/vip/access'
import { applyModeration, moderationSchema } from '@/lib/vip/moderation'

export const dynamic = 'force-dynamic'

/**
 * POST /api/admin/vip/moderation — one endpoint for every moderation action
 * (lib/vip/moderation.ts moderationSchema):
 *   hide_post / restore_post / pin_post / unpin_post / announce_post / unannounce_post
 *   hide_comment / restore_comment                    (silent, reversible)
 *   remove_post / remove_comment                      (hidden + a notice to the author)
 *   resolve_report / dismiss_report                   (the reporter is told it was reviewed)
 *   warn_member / suspend_member (optional days) / unsuspend_member / ban_member / unban_member
 *   resolve_appeal (UPHELD | REVERSED — reversing undoes the decision)
 * Nothing is deleted. Every action is audit-logged.
 */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = moderationSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })
  const r = await applyModeration(gate.userId, parsed.data)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}
