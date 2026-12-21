import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, CheckCircle2, CircleSlash, Clock, LogIn, Users } from 'lucide-react'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { eventRoster } from '@/lib/vip/attendance'
import { getEarningRule } from '@/lib/vip/earning'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'

export const dynamic = 'force-dynamic'

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) + ' UTC' : '—'

/**
 * One session's attendance roster: everyone who RSVP'd or joined, when they
 * joined, and the team's call. Marking attended / absent moves the
 * attendance points exactly once (lib/vip/attendance.ts).
 */
export default async function AdminVipEventRosterPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const event = await prisma.vipEvent.findUnique({ where: { id }, select: { id: true, title: true, startsAt: true, endsAt: true, capacity: true, cancelledAt: true } })
  if (!event) notFound()
  const [roster, rule] = await Promise.all([eventRoster(id), getEarningRule('vip.points.event')])
  const started = event.startsAt.getTime() - 15 * 60e3 <= Date.now()
  const going = roster.filter((r) => r.rsvp === 'GOING').length
  const waitlist = roster.filter((r) => r.rsvp === 'WAITLIST').length
  const joined = roster.filter((r) => r.joinedAt).length
  const attendedN = roster.filter((r) => r.attended).length
  const pointsPaid = roster.reduce((s, r) => s + r.points, 0)
  const endpoint = `/api/admin/vip/events/${id}/attendance`

  const stats = [
    { label: 'Going', value: going, icon: Users },
    { label: 'Waitlist', value: waitlist, icon: Clock },
    { label: 'Joined live', value: joined, icon: LogIn },
    { label: 'Attended', value: attendedN, icon: CheckCircle2 },
  ]

  return (
    <div className="space-y-5">
      <Link href="/admin/vip/events" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All events
      </Link>
      <div className="glass rounded-2xl p-5">
        <h2 className="text-lg font-semibold">{event.title}</h2>
        <p className="mt-1 text-xs text-white/40">
          {formatDate(event.startsAt)} {event.startsAt.toISOString().slice(11, 16)} UTC
          {event.capacity ? ` · capacity ${event.capacity}` : ''}
          {event.cancelledAt && <span className="text-amber-300"> · cancelled</span>}
          {' · '}attendance points: {rule > 0 ? `${rule.toLocaleString('en-US')} per member` : 'off'} · {pointsPaid.toLocaleString('en-US')} paid in total
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl bg-white/[0.03] p-3">
              <dt className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-white/40">
                <s.icon className="h-3.5 w-3.5" aria-hidden="true" /> {s.label}
              </dt>
              <dd className="mt-1 text-2xl font-bold tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
        {!started && (
          <p className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white/60">
            Attendance can be marked from 15 minutes before the start. Until then this is the RSVP list.
          </p>
        )}
      </div>

      <div className="glass overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wider text-white/40">
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">RSVP</th>
                <th className="px-4 py-3">Joined</th>
                <th className="px-4 py-3">Attendance</th>
                <th className="px-4 py-3 text-right">Points</th>
                <th className="px-4 py-3">Mark</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {roster.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-white/30">Nobody has RSVP’d or joined this session.</td>
                </tr>
              )}
              {roster.map((r) => (
                <tr key={r.userId} data-testid="roster-row">
                  <td className="px-4 py-3">
                    <Link href={`/admin/vip/members/${r.userId}`} className="font-medium hover:underline">{r.name}</Link>
                    <p className="text-xs text-white/40">{r.email}</p>
                  </td>
                  <td className="px-4 py-3 text-white/70">
                    {r.rsvp === 'GOING' ? 'Going' : r.rsvp === 'WAITLIST' ? 'Waitlist' : <span className="text-white/35">No RSVP</span>}
                    {r.rsvpAt && <p className="text-xs text-white/35">{when(r.rsvpAt)}</p>}
                  </td>
                  <td className="px-4 py-3 text-white/70">{r.joinedAt ? when(r.joinedAt) : <span className="text-white/35">—</span>}</td>
                  <td className="px-4 py-3">
                    {r.attended ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-200">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Attended
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium text-white/50">
                        <CircleSlash className="h-3.5 w-3.5" aria-hidden="true" /> {r.status === 'ABSENT' ? 'Absent' : 'Not attended'}
                      </span>
                    )}
                    <p className="mt-0.5 text-xs text-white/35">{r.status ? `Marked by the team ${when(r.markedAt)}` : r.joinedAt ? 'From the Join link' : ''}</p>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-300">{r.points ? r.points.toLocaleString('en-US') : <span className="text-white/35">0</span>}</td>
                  <td className="px-4 py-3">
                    {started ? (
                      <div className="flex flex-wrap gap-1.5">
                        {r.status !== 'ATTENDED' && (
                          <AdminActionButton endpoint={endpoint} tone="primary" label="Attended" body={{ userId: r.userId, status: 'ATTENDED' }} />
                        )}
                        {r.status !== 'ABSENT' && (
                          <AdminActionButton
                            endpoint={endpoint}
                            label="Absent"
                            confirmText={r.points > 0 ? `Mark ${r.name} absent? The ${r.points.toLocaleString('en-US')} attendance points are taken back.` : undefined}
                            body={{ userId: r.userId, status: 'ABSENT' }}
                          />
                        )}
                        {r.status && <AdminActionButton endpoint={endpoint} label="Clear" body={{ userId: r.userId, status: null }} />}
                      </div>
                    ) : (
                      <span className="text-xs text-white/35">After the start</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
