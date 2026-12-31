import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { formatEventTime } from '@/lib/vip/emails'
import { getAdminBooking } from '@/lib/vip/coaching/bookings'
import { memberPlans } from '@/lib/vip/coaching/programs'
import { getCoachingSettings } from '@/lib/vip/coaching/settings'
import { prisma } from '@/lib/prisma'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'
import { BookingNotesForm, CoachingSubNav } from '@/components/admin/vip/coaching-forms'

export const dynamic = 'force-dynamic'

const API = '/api/admin/vip/coaching/bookings'
const STATUS_LABEL: Record<string, string> = { PENDING: 'Waiting to confirm', CONFIRMED: 'Confirmed', COMPLETED: 'Completed', NO_SHOW: 'No-show', CANCELLED: 'Cancelled' }

/** One coaching call: status, notes, and the member's fitness context (when they shared it). */
export default async function AdminCoachingBooking({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const data = await getAdminBooking(id)
  if (!data) notFound()
  const { booking: b, coach, member, history, fitness } = data
  const [names, { timeZone: tz }, plans, intake] = await Promise.all([
    getTierLabels(),
    getCoachingSettings(),
    memberPlans(b.userId),
    prisma.vipCoachingIntake.findFirst({ where: { userId: b.userId }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, createdAt: true } }),
  ])
  const now = new Date()
  const open = b.status === 'PENDING' || b.status === 'CONFIRMED'

  return (
    <div>
      <CoachingSubNav />
      <Link href="/admin/vip/coaching" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> All calls
      </Link>
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <div className="min-w-0 space-y-6">
          <section className="glass rounded-2xl p-5" data-testid="booking-detail">
            <p className="text-xs uppercase tracking-wider text-white/40">{STATUS_LABEL[b.status]}{b.extra ? ' · extra call' : ''}</p>
            <h2 className="mt-1 text-lg font-semibold">{formatEventTime(b.startsAt, tz)}</h2>
            <p className="text-sm text-white/50">
              {Math.round((b.endsAt.getTime() - b.startsAt.getTime()) / 60000)} minutes with {coach?.name ?? 'a former coach'}
            </p>
            <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-white/40">Member</dt>
                <dd>
                  <Link href={`/admin/vip/members/${member.id}`} className="text-brand-300 hover:underline">{member.displayName}</Link> · {member.email}
                </dd>
              </div>
              <div>
                <dt className="text-white/40">Level</dt>
                <dd>{member.tier === 'NONE' ? 'No active membership' : names[member.tier as 'CLUB']} (booked at {b.tier === 'NONE' ? 'no level' : names[b.tier as 'CLUB']})</dd>
              </div>
              <div>
                <dt className="text-white/40">Meeting link</dt>
                <dd className="break-all">{b.meetingUrl || coach?.meetingUrl || <span className="text-amber-200">None set — add one below or on the coach.</span>}</dd>
              </div>
              <div>
                <dt className="text-white/40">Booked</dt>
                <dd>{formatEventTime(b.createdAt, tz)}</dd>
              </div>
              {b.status === 'CANCELLED' && (
                <div className="sm:col-span-2">
                  <dt className="text-white/40">Cancelled</dt>
                  <dd>
                    By {b.cancelledBy === 'MEMBER' ? 'the member' : 'the team'}
                    {b.cancelledAt ? ` on ${formatEventTime(b.cancelledAt, tz)}` : ''}
                    {b.cancelReason ? ` — ${b.cancelReason}` : ''}
                  </dd>
                </div>
              )}
            </dl>
            <div className="mt-4">
              <p className="text-sm text-white/40">Agenda from the member</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-white/80">{b.agenda || 'No agenda added.'}</p>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {b.status === 'PENDING' && <AdminActionButton endpoint={API} tone="primary" label="Confirm" body={{ op: 'status', id: b.id, action: 'confirm' }} />}
              {(b.status === 'NO_SHOW' || b.status === 'COMPLETED') && <AdminActionButton endpoint={API} label="Set back to confirmed" body={{ op: 'status', id: b.id, action: 'confirm' }} />}
              {b.status !== 'CANCELLED' && b.startsAt <= now && b.status !== 'COMPLETED' && <AdminActionButton endpoint={API} label="Mark completed" body={{ op: 'status', id: b.id, action: 'complete' }} />}
              {b.status !== 'CANCELLED' && b.startsAt <= now && b.status !== 'NO_SHOW' && <AdminActionButton endpoint={API} label="Mark no-show" body={{ op: 'status', id: b.id, action: 'no_show' }} />}
              {open && (
                <AdminActionButton
                  endpoint={API}
                  tone="danger"
                  label="Cancel call"
                  confirmText="Cancel this call? The member is told and it no longer counts toward their month."
                  prompt={{ field: 'reason', question: 'Reason the member sees (optional)' }}
                  body={{ op: 'status', id: b.id, action: 'cancel' }}
                />
              )}
            </div>
          </section>

          <section className="glass rounded-2xl p-5" data-testid="booking-fitness">
            <h2 className="font-semibold">Training context</h2>
            {intake && (
              <p className="mt-2 text-sm">
                <Link href={`/admin/vip/coaching/intakes/${intake.id}`} className="text-brand-300 hover:underline">Training intake</Link>{' '}
                <span className="text-white/40">({intake.status.toLowerCase().replace('_', ' ')}, sent {formatEventTime(intake.createdAt, tz)})</span>
              </p>
            )}
            {plans.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {plans.map((p) => (
                  <li key={p.programId}>
                    Custom program: <Link href={`/admin/vip/fitness/programs/${p.programId}`} className="text-brand-300 hover:underline">{p.title}</Link>{' '}
                    <span className="text-white/40">({p.published ? 'delivered' : 'draft'})</span>
                  </li>
                ))}
              </ul>
            )}
            {!fitness ? (
              <p className="mt-3 text-sm text-white/40">The member chose not to share their check-ins and training log for this call.</p>
            ) : (
              <div className="mt-3 space-y-3 text-sm">
                <p className="text-white/60">{fitness.workouts30d} workouts finished in the last 30 days.</p>
                {fitness.enrollments.length > 0 && (
                  <ul className="space-y-1">
                    {fitness.enrollments.map((e) => (
                      <li key={e.programId}>
                        <Link href={`/admin/vip/fitness/programs/${e.programId}`} className="text-brand-300 hover:underline">{e.title}</Link>{' '}
                        <span className="text-white/40">· {e.status.toLowerCase()} · {e.completed} days done</span>
                      </li>
                    ))}
                  </ul>
                )}
                {fitness.latestMetric && (
                  <p className="text-white/60">
                    Latest measurements ({fitness.latestMetric.date}):{' '}
                    {[
                      fitness.latestMetric.weightKg != null ? `${fitness.latestMetric.weightKg} kg` : null,
                      fitness.latestMetric.bodyFatPct != null ? `${fitness.latestMetric.bodyFatPct}% body fat` : null,
                      fitness.latestMetric.waistCm != null ? `waist ${fitness.latestMetric.waistCm} cm` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'no values'}
                  </p>
                )}
                {fitness.checkins.length > 0 ? (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-white/40">
                        <th className="py-1 font-medium">Check-in</th>
                        <th className="py-1 font-medium">Sleep</th>
                        <th className="py-1 font-medium">Steps</th>
                        <th className="py-1 font-medium">Mood</th>
                        <th className="py-1 font-medium">Energy</th>
                        <th className="py-1 font-medium">Trained</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fitness.checkins.map((c) => (
                        <tr key={c.date} className="border-t border-white/5">
                          <td className="py-1">{c.date}</td>
                          <td className="py-1">{c.sleepHours ?? '—'}</td>
                          <td className="py-1">{c.steps ?? '—'}</td>
                          <td className="py-1">{c.mood ?? '—'}</td>
                          <td className="py-1">{c.energy ?? '—'}</td>
                          <td className="py-1">{c.workoutDone ? 'Yes' : 'No'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-white/40">No daily check-ins yet.</p>
                )}
              </div>
            )}
          </section>

          {history.length > 0 && (
            <section className="glass rounded-2xl p-5">
              <h2 className="font-semibold">Other calls with this member</h2>
              <ul className="mt-2 divide-y divide-white/5 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="py-2">
                    <Link href={`/admin/vip/coaching/bookings/${h.id}`} className="hover:underline">{formatEventTime(new Date(h.startsAt), tz)}</Link>{' '}
                    <span className="text-white/40">· {STATUS_LABEL[h.status]}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <BookingNotesForm id={b.id} memberNotes={b.memberNotes} privateNotes={b.privateNotes} meetingUrl={b.meetingUrl} />
      </div>
    </div>
  )
}
