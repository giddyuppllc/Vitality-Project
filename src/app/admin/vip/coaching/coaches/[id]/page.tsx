import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getCoachAdmin } from '@/lib/vip/coaching/coaches'
import { getCoachingSettings } from '@/lib/vip/coaching/settings'
import { fmtHm, localDate } from '@/lib/vip/coaching/slots'
import { openSlots } from '@/lib/vip/coaching/bookings'
import { formatEventTime } from '@/lib/vip/emails'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'
import { BlackoutForm, CoachForm, CoachingSubNav, ExtraSlotForm, WEEKDAYS, WindowForm } from '@/components/admin/vip/coaching-forms'

export const dynamic = 'force-dynamic'

const API = '/api/admin/vip/coaching/coaches'

/** One coach: profile, booking rules, weekly windows, extra times and days off. */
export default async function AdminCoachPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const data = await getCoachAdmin(id)
  if (!data) notFound()
  const { coach, windows, extras, blackouts, upcoming } = data
  const { timeZone: tz } = await getCoachingSettings()
  const today = localDate(new Date(), tz)
  const preview = (await openSlots(coach.id, { tz })).slice(0, 8)

  return (
    <div>
      <CoachingSubNav />
      <Link href="/admin/vip/coaching/coaches" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> All coaches
      </Link>
      <div className="grid gap-6 xl:grid-cols-[26rem_1fr]">
        <div className="space-y-3">
          <CoachForm
            coach={{
              id: coach.id,
              name: coach.name,
              headline: coach.headline,
              bio: coach.bio,
              photoUrl: coach.photoUrl,
              userId: coach.userId,
              meetingUrl: coach.meetingUrl,
              active: coach.active,
              sortOrder: coach.sortOrder,
              slotMinutes: coach.slotMinutes,
              bufferMinutes: coach.bufferMinutes,
              minNoticeHours: coach.minNoticeHours,
              horizonDays: coach.horizonDays,
              cancelCutoffHours: coach.cancelCutoffHours,
              autoConfirm: coach.autoConfirm,
            }}
          />
          <p className="px-1 text-xs text-white/40">{upcoming} upcoming {upcoming === 1 ? 'call' : 'calls'}.</p>
          <AdminActionButton
            endpoint={API}
            tone="danger"
            label="Delete coach"
            confirmText="Delete this coach and their availability? Past calls stay in the history. A coach with upcoming calls cannot be deleted — switch them off instead."
            body={{ op: 'coach.delete', id: coach.id }}
          />
        </div>
        <div className="min-w-0 space-y-6">
          <section className="glass rounded-2xl p-5" data-testid="coach-windows">
            <h2 className="font-semibold">Weekly hours</h2>
            <p className="mt-1 text-sm text-white/40">Repeats every week, in {tz}. Each window is cut into {coach.slotMinutes}-minute calls with {coach.bufferMinutes} minutes between them.</p>
            {windows.length === 0 ? (
              <p className="mt-3 text-sm text-white/40">No weekly hours yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/5 text-sm">
                {windows.map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-2 py-2">
                    <span>{WEEKDAYS[w.weekday]} · {fmtHm(w.startMinute)}–{fmtHm(w.endMinute)}</span>
                    <AdminActionButton endpoint={API} tone="danger" label="Remove" body={{ op: 'availability.remove', kind: 'window', id: w.id }} />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4">
              <WindowForm coachId={coach.id} />
            </div>
          </section>

          <section className="glass rounded-2xl p-5">
            <h2 className="font-semibold">Extra times</h2>
            <p className="mt-1 text-sm text-white/40">One-off blocks outside the weekly hours. They count even on a day off.</p>
            {extras.length === 0 ? (
              <p className="mt-3 text-sm text-white/40">No extra times coming up.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/5 text-sm">
                {extras.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      {formatEventTime(x.startsAt, tz)} → {new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(x.endsAt)}
                      {x.note ? <span className="text-white/40"> · {x.note}</span> : null}
                    </span>
                    <AdminActionButton endpoint={API} tone="danger" label="Remove" body={{ op: 'availability.remove', kind: 'extra', id: x.id }} />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4">
              <ExtraSlotForm coachId={coach.id} />
            </div>
          </section>

          <section className="glass rounded-2xl p-5">
            <h2 className="font-semibold">Days off</h2>
            <p className="mt-1 text-sm text-white/40">No weekly hours on these dates. Calls already booked on the day stay booked — move or cancel them from Bookings.</p>
            {blackouts.filter((b) => b.date >= today).length === 0 ? (
              <p className="mt-3 text-sm text-white/40">No days off coming up.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/5 text-sm">
                {blackouts
                  .filter((b) => b.date >= today)
                  .map((b) => (
                    <li key={b.id} className="flex items-center justify-between gap-2 py-2">
                      <span>
                        {b.date}
                        {b.note ? <span className="text-white/40"> · {b.note}</span> : null}
                      </span>
                      <AdminActionButton endpoint={API} tone="danger" label="Remove" body={{ op: 'availability.remove', kind: 'blackout', id: b.id }} />
                    </li>
                  ))}
              </ul>
            )}
            <div className="mt-4">
              <BlackoutForm coachId={coach.id} />
            </div>
          </section>

          <section className="glass rounded-2xl p-5">
            <h2 className="font-semibold">Next open times members see</h2>
            {!coach.active ? (
              <p className="mt-2 text-sm text-white/40">This coach is switched off, so members see no times.</p>
            ) : preview.length === 0 ? (
              <p className="mt-2 text-sm text-white/40">No open times in the next {coach.horizonDays} days. Add weekly hours or extra times.</p>
            ) : (
              <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                {preview.map((s) => (
                  <li key={s.startsAt.toISOString()}>{formatEventTime(s.startsAt, tz)}</li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
