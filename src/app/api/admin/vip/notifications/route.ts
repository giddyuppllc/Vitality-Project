import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { NOTIFICATION_KEYS, NOTIFICATION_TYPES } from '@/lib/vip/notification-types'
import { getNotificationToggles, setNotificationToggle } from '@/lib/vip/notification-center'

export const dynamic = 'force-dynamic'

/** GET /api/admin/vip/notifications — every automated notification type with its switches. */
export async function GET() {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const toggles = await getNotificationToggles()
  return NextResponse.json({ types: NOTIFICATION_TYPES.map((t) => ({ ...t, on: toggles.get(t.key) })) })
}

const change = z.object({
  key: z.string().refine((k) => NOTIFICATION_KEYS.includes(k), 'Unknown notification'),
  channel: z.enum(['email', 'inapp']),
  on: z.boolean(),
})
const schema = z.object({ changes: z.array(change).min(1).max(200) })

/** PUT /api/admin/vip/notifications {changes:[{key, channel, on}]} — switch types on or off. */
export async function PUT(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  try {
    for (const c of parsed.data.changes) await setNotificationToggle(c.key, c.channel, c.on)
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed' }, { status: 400 })
  }
  await logAudit({ userId: gate.userId, action: 'vip.notifications.toggle', entityType: 'SiteSetting', metadata: { changes: parsed.data.changes } })
  const toggles = await getNotificationToggles()
  return NextResponse.json({ ok: true, toggles: Object.fromEntries(toggles) })
}
