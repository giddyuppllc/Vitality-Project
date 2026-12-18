import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { zodMessage } from '@/lib/zod-message'
import { NOTIFICATIONS, toggleSettingKey, type NotifyChannel } from '@/lib/notify/catalog'
import { getNotificationToggles } from '@/lib/notify'
import { STUCK_DAYS_SETTING } from '@/lib/notify/jobs'

export const dynamic = 'force-dynamic'

/** Every switch the owner may flip: notify.<key>.<channel>. Nothing else. */
const TOGGLE_KEYS = new Set(
  NOTIFICATIONS.flatMap((n) => (n.channels as readonly NotifyChannel[]).map((ch) => toggleSettingKey(n.key, ch))),
)

const schema = z
  .object({
    toggles: z.record(z.string(), z.boolean()).optional(),
    stuckOrderDays: z.number().int().min(1).max(60).optional(),
  })
  .refine((v) => v.toggles !== undefined || v.stuckOrderDays !== undefined, { message: 'Nothing to change' })

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'ADMIN') return null
  return session
}

export async function GET() {
  const session = await requireAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const stuck = await prisma.siteSetting.findUnique({ where: { key: STUCK_DAYS_SETTING } })
  return NextResponse.json({
    notifications: NOTIFICATIONS,
    toggles: await getNotificationToggles(),
    stuckOrderDays: stuck ? Number.parseInt(stuck.value, 10) || 3 : 3,
  })
}

/** PUT { toggles: { "notify.order.shipped.email": false }, stuckOrderDays?: 5 } — audit-logged. */
export async function PUT(req: NextRequest) {
  const session = await requireAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  const { toggles = {}, stuckOrderDays } = parsed.data

  const unknown = Object.keys(toggles).filter((k) => !TOGGLE_KEYS.has(k))
  if (unknown.length) {
    return NextResponse.json({ error: `Not a notification switch: ${unknown.join(', ')}` }, { status: 400 })
  }

  const before = await getNotificationToggles()
  const writes: Array<[string, string]> = Object.entries(toggles).map(([k, on]) => [k, on ? 'on' : 'off'])
  if (stuckOrderDays !== undefined) writes.push([STUCK_DAYS_SETTING, String(stuckOrderDays)])
  await prisma.$transaction(
    writes.map(([key, value]) => prisma.siteSetting.upsert({ where: { key }, create: { key, value }, update: { value } })),
  )

  const changes = Object.entries(toggles)
    .filter(([k, on]) => before[k] !== on)
    .map(([key, on]) => ({ key, from: before[key] ? 'on' : 'off', to: on ? 'on' : 'off' }))
  if (stuckOrderDays !== undefined) changes.push({ key: STUCK_DAYS_SETTING, from: '', to: String(stuckOrderDays) })
  if (changes.length) {
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'settings.notifications',
      entityType: 'SiteSetting',
      metadata: { changes },
    })
  }
  return NextResponse.json({ ok: true, toggles: await getNotificationToggles() })
}
