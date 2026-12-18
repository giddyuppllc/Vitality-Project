import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { NOTIFICATION_TYPES, type NotifyArea } from '@/lib/vip/notification-types'
import { KIND_LABELS } from '@/lib/vip/email-prefs'
import { getNotificationToggles } from '@/lib/vip/notification-center'
import { NotificationBulk, NotificationSwitch } from '@/components/admin/vip/notification-toggles'

export const dynamic = 'force-dynamic'

/**
 * Every automated clubhouse notification, with an email switch and an in-app
 * switch per type. New emails start OFF so the owner can read each one here
 * before it goes live. Below: the delivery log (last 7 days).
 */
export default async function AdminVipNotificationsPage() {
  await requireAdminPage()
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600e3)
  const [toggles, counts, recent, failed, since] = await Promise.all([
    getNotificationToggles(),
    prisma.vipNotificationDelivery.groupBy({ by: ['type', 'channel', 'status'], where: { createdAt: { gte: weekAgo }, channel: { in: ['EMAIL', 'INAPP'] } }, _count: { _all: true } }),
    prisma.vipNotificationDelivery.findMany({ where: { channel: 'EMAIL' }, orderBy: { createdAt: 'desc' }, take: 40 }),
    prisma.vipNotificationDelivery.count({ where: { channel: 'EMAIL', status: 'FAILED', createdAt: { gte: weekAgo } } }),
    prisma.siteSetting.findUnique({ where: { key: 'vip.notify.since' } }),
  ])
  const stat = (type: string, channel: 'EMAIL' | 'INAPP', status: string) =>
    counts.find((c) => c.type === type && c.channel === channel && c.status === status)?._count._all ?? 0
  const areas = [...new Set(NOTIFICATION_TYPES.map((t) => t.area))] as NotifyArea[]
  const emailKeys = NOTIFICATION_TYPES.filter((t) => t.email).map((t) => t.key)
  const emailOn = NOTIFICATION_TYPES.filter((t) => toggles.get(t.key)?.email).length

  return (
    <div className="space-y-6">
      <div className="glass rounded-2xl p-5 text-sm">
        <h2 className="font-semibold">Automated notifications</h2>
        <p className="mt-1 text-white/60">
          {NOTIFICATION_TYPES.length} types · {emailKeys.length} with email ({emailOn} on) · {NOTIFICATION_TYPES.filter((t) => t.inApp).length} with an in-app line.
          New emails start <strong>off</strong> so you can review them first; the emails that already existed stay on. Transactional emails ignore the
          member’s email groups; every other email carries a one-click unsubscribe. Sent by the <code>vip-lifecycle</code> cron every 15 minutes
          (and right away for RSVPs, redemptions, sign-ins and event edits).
          {since ? ` Watching for activity since ${new Date(since.value).toUTCString()}.` : ' Not run yet.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <NotificationBulk keys={emailKeys} channel="email" on label="Turn every email on" />
          <NotificationBulk keys={emailKeys} channel="email" on={false} label="Turn every email off" />
        </div>
        {failed > 0 && <p className="mt-3 text-amber-300">{failed} email{failed > 1 ? 's' : ''} failed in the last 7 days — see the log below.</p>}
      </div>

      {areas.map((area) => (
        <section key={area} className="glass overflow-x-auto rounded-2xl p-5">
          <h3 className="mb-3 font-semibold">{area}</h3>
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-white/40">
              <tr>
                <th className="py-2 pr-3">Notification</th>
                <th className="py-2 pr-3">When / who</th>
                <th className="py-2 pr-3">Kind</th>
                <th className="py-2 pr-3">Email</th>
                <th className="py-2 pr-3">In-app</th>
                <th className="py-2">7 days</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {NOTIFICATION_TYPES.filter((t) => t.area === area).map((t) => {
                const sw = toggles.get(t.key)
                return (
                  <tr key={t.key} className="align-top">
                    <td className="py-3 pr-3">
                      <p className="font-medium">
                        {t.label} {t.status === 'new' && <span className="ml-1 rounded bg-brand-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-brand-200">NEW</span>}
                      </p>
                      <p className="text-xs text-white/40"><code>{t.key}</code></p>
                      {t.email && <p className="mt-1 text-xs text-white/60">Subject: “{t.subject}”</p>}
                    </td>
                    <td className="py-3 pr-3 text-xs text-white/60">
                      {t.trigger}
                      <br />→ {t.recipient}
                    </td>
                    <td className="py-3 pr-3 text-xs text-white/60">
                      {t.transactional ? 'Transactional' : 'Optional'}
                      {t.pref && <><br />Group: {KIND_LABELS[t.pref]}</>}
                    </td>
                    <td className="py-3 pr-3">{t.email ? <NotificationSwitch typeKey={t.key} channel="email" initial={!!sw?.email} label={`${t.label} email`} /> : <span className="text-xs text-white/30">—</span>}</td>
                    <td className="py-3 pr-3">{t.inApp ? <NotificationSwitch typeKey={t.key} channel="inapp" initial={!!sw?.inApp} label={`${t.label} in-app`} /> : <span className="text-xs text-white/30">—</span>}</td>
                    <td className="py-3 text-xs text-white/60">
                      {t.email && <>✉ {stat(t.key, 'EMAIL', 'SENT')}{stat(t.key, 'EMAIL', 'FAILED') ? <span className="text-amber-300"> ({stat(t.key, 'EMAIL', 'FAILED')} failed)</span> : null}<br /></>}
                      {t.inApp && <>◉ {stat(t.key, 'INAPP', 'SENT')}</>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      ))}

      <section className="glass overflow-x-auto rounded-2xl p-5">
        <h3 className="mb-3 font-semibold">Email delivery log (latest 40)</h3>
        {recent.length === 0 ? (
          <p className="text-sm text-white/40">Nothing sent yet.</p>
        ) : (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-white/40">
              <tr>
                <th className="py-2 pr-3">When (UTC)</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Subject</th>
                <th className="py-2 pr-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {recent.map((d) => (
                <tr key={d.id}>
                  <td className="py-2 pr-3 text-xs text-white/50">{d.createdAt.toISOString().slice(0, 16).replace('T', ' ')}</td>
                  <td className="py-2 pr-3 text-xs"><code>{d.type}</code></td>
                  <td className="py-2 pr-3 text-xs text-white/70">{d.subject ?? '—'}</td>
                  <td className={`py-2 pr-3 text-xs ${d.status === 'FAILED' ? 'text-amber-300' : 'text-white/60'}`}>
                    {d.status}
                    {d.detail ? ` — ${d.detail}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
