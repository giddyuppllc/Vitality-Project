import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { Bell, ArrowLeft } from 'lucide-react'
import { NOTIFICATIONS, NOTIFY_GROUP_ORDER, getNotificationDef } from '@/lib/notify/catalog'
import { getNotificationToggles } from '@/lib/notify'
import { STUCK_DAYS_SETTING } from '@/lib/notify/jobs'
import { NotificationSettingsClient } from './settings-client'
import { ownerAlertEmail } from '@/lib/site-settings'

export const dynamic = 'force-dynamic'

/**
 * Every automated store email / admin alert, with an on/off switch per
 * channel, plus the send log (failures first). Switches live in SiteSetting
 * (notify.<key>.<channel>); see lib/notify.
 */
export default async function NotificationSettingsPage() {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') redirect('/auth/login')

  const since = new Date(Date.now() - 30 * 86400e3)
  const [toggles, stuck, failures, recent, counts] = await Promise.all([
    getNotificationToggles(),
    prisma.siteSetting.findUnique({ where: { key: STUCK_DAYS_SETTING } }),
    prisma.notificationLog.findMany({ where: { status: 'FAILED' }, orderBy: { updatedAt: 'desc' }, take: 25 }),
    prisma.notificationLog.findMany({ where: { channel: 'EMAIL' }, orderBy: { createdAt: 'desc' }, take: 40 }),
    prisma.notificationLog.groupBy({ by: ['key', 'status'], where: { createdAt: { gte: since } }, _count: true }),
  ])

  const sent30 = new Map<string, number>()
  for (const c of counts) {
    if (c.status !== 'SENT') continue
    const k = c.key.replace(/#inapp$/, '')
    sent30.set(k, (sent30.get(k) ?? 0) + c._count)
  }

  const groups = NOTIFY_GROUP_ORDER.map((g) => ({
    group: g,
    items: NOTIFICATIONS.filter((n) => n.group === g).map((n) => ({
      key: n.key,
      label: n.label,
      subject: n.subject,
      trigger: n.trigger,
      audience: n.audience,
      kind: n.kind,
      channels: [...n.channels],
      status: n.status,
      sent30: sent30.get(n.key) ?? 0,
    })),
  })).filter((g) => g.items.length)

  const labelOf = (key: string) => getNotificationDef(key.replace(/#inapp$/, ''))?.label ?? key

  return (
    <div className="max-w-5xl">
      <a href="/admin/notifications" className="inline-flex items-center gap-1.5 text-sm text-white/40 hover:text-white mb-4">
        <ArrowLeft className="w-4 h-4" /> Notifications
      </a>
      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Bell className="w-5 h-5" /> Email &amp; alert settings
        </h1>
        <p className="text-white/40 mt-1 text-sm max-w-3xl">
          Every automated message the store sends. Switch any one off and it stops at once — nothing is queued. Customer
          marketing emails also respect each customer&apos;s own choices in their account. Each message is sent at most once
          per event; a failed send is retried automatically (up to 3 tries) and raises an alert in the bell. To change what
          an email says, use <a href="/admin/emails" className="underline">Email wording</a>.
        </p>
      </div>

      <NotificationSettingsClient
        groups={groups}
        toggles={toggles}
        stuckOrderDays={stuck ? Number.parseInt(stuck.value, 10) || 3 : 3}
        adminEmailSet={!!(await ownerAlertEmail())}
      />

      <section id="log" className="mt-10">
        <h2 className="text-lg font-semibold mb-3">Failed sends</h2>
        <div className="glass rounded-2xl overflow-hidden">
          {failures.length === 0 ? (
            <p className="px-5 py-6 text-sm text-white/40">No failed sends.</p>
          ) : (
            <ul className="divide-y divide-white/5">
              {failures.map((f) => (
                <li key={f.id} className="px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-red-300">{labelOf(f.key)}</span>
                    <span className="text-white/50">→ {f.recipient}</span>
                    <span className="text-white/30 text-xs">
                      {formatDate(f.updatedAt)} · try {f.attempts} of 3
                    </span>
                  </div>
                  {f.error && <p className="text-xs text-white/40 mt-1 break-words">{f.error}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <h2 className="text-lg font-semibold mt-8 mb-3">Recent emails</h2>
        <div className="glass rounded-2xl overflow-x-auto">
          {recent.length === 0 ? (
            <p className="px-5 py-6 text-sm text-white/40">Nothing sent yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-white/40 text-xs uppercase tracking-wider">
                  <th className="px-5 py-3 font-medium">When</th>
                  <th className="px-3 py-3 font-medium">Type</th>
                  <th className="px-3 py-3 font-medium">To</th>
                  <th className="px-3 py-3 font-medium">Subject</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-2.5 text-white/50 whitespace-nowrap">{formatDate(r.createdAt)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{labelOf(r.key)}</td>
                    <td className="px-3 py-2.5 text-white/60">{r.recipient}</td>
                    <td className="px-3 py-2.5 text-white/60 max-w-xs truncate">{r.subject}</td>
                    <td className={`px-5 py-2.5 text-xs font-semibold ${r.status === 'SENT' ? 'text-emerald-400' : r.status === 'FAILED' ? 'text-red-400' : 'text-amber-300'}`}>
                      {r.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  )
}
