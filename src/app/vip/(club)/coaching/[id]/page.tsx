import { notFound } from 'next/navigation'
import { CalendarPlus, Video } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { AGENDA_MAX, getMemberBooking, listActiveCoaches } from '@/lib/vip/coaching/bookings'
import { getCoachingSettings } from '@/lib/vip/coaching/settings'
import { renderLessonMarkdown } from '@/lib/vip/text'
import { AgendaEditor, BookingPicker, CancelCallButton } from '@/components/vip/coaching'
import { LocalTime } from '@/components/vip/local-time'
import { BackLink } from '@/components/vip/fitness/bits'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Coaching call' }

const STATUS = { PENDING: 'Waiting for the team to confirm', CONFIRMED: 'Confirmed', COMPLETED: 'Done', NO_SHOW: 'Missed', CANCELLED: 'Cancelled' } as const

/** One of the member's coaching calls: time, link, agenda, coach's notes; move or cancel until the cutoff. */
export default async function CoachingCallPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireVipPage('member')
  const { id } = await params
  const b = await getMemberBooking(viewer.userId, id)
  if (!b) notFound()
  const [coaches, settings] = await Promise.all([listActiveCoaches(), getCoachingSettings()])
  const upcoming = (b.status === 'PENDING' || b.status === 'CONFIRMED') && new Date(b.endsAt) > new Date()

  return (
    <div className="mx-auto max-w-2xl">
      <BackLink href="/coaching">Coaching calls</BackLink>
      <article className="vip-surface-strong p-5 sm:p-7" data-testid="coaching-call">
        <p className="vip-kicker">{STATUS[b.status]}{b.extra ? ' · extra call' : ''}</p>
        <h1 className="mt-2 text-2xl font-bold"><LocalTime iso={b.startsAt} /></h1>
        <p className="mt-1 text-white/65">
          {Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60000)}-minute call with {b.coach.name}
        </p>

        {b.status === 'CANCELLED' && (
          <p className="mt-4 text-sm text-white/65">
            {b.cancelledBy === 'TEAM' ? `The team cancelled this call${b.cancelReason ? `: ${b.cancelReason}` : '.'}` : b.cancelReason === 'Moved to a new time' ? 'You moved this call to a new time.' : 'You cancelled this call.'} It does not count toward your month.
          </p>
        )}

        {upcoming && (
          <div className="mt-5 flex flex-wrap gap-2">
            {b.meetingUrl ? (
              <a href={b.meetingUrl} target="_blank" rel="noopener noreferrer" className="vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white" data-testid="join-call">
                <Video className="h-4 w-4" aria-hidden="true" /> Join the call
              </a>
            ) : (
              <p className="text-sm text-white/60">{b.status === 'PENDING' ? 'The meeting link appears here once the team confirms the call.' : 'The team adds the meeting link here before the call.'}</p>
            )}
            {b.status === 'CONFIRMED' && (
              <a href={`/api/vip/coaching/bookings/${b.id}/ics`} className="vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-sm font-semibold text-white/85 hover:bg-white/[0.08]">
                <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Add to calendar
              </a>
            )}
          </div>
        )}

        {b.memberNotes && (
          <section className="mt-6" aria-labelledby="notes-h" data-testid="coach-notes">
            <h2 id="notes-h" className="text-base font-semibold">Notes from {b.coach.name}</h2>
            <div className="vip-prose mt-2 text-sm leading-relaxed text-white/80" dangerouslySetInnerHTML={{ __html: renderLessonMarkdown(b.memberNotes) }} />
          </section>
        )}

        {upcoming ? (
          <div className="mt-6 space-y-6">
            {b.changeable ? (
              <>
                <AgendaEditor bookingId={b.id} agenda={b.agenda} shareFitness={b.shareFitness} agendaMax={AGENDA_MAX} />
                <details className="rounded-xl border border-white/10 p-4">
                  <summary className="vip-focus cursor-pointer rounded text-sm font-semibold">Move this call</summary>
                  <div className="mt-4">
                    <BookingPicker coaches={coaches} reschedule={{ bookingId: b.id, coachId: b.coach.id }} agendaMax={AGENDA_MAX} />
                  </div>
                </details>
                <div>
                  <CancelCallButton bookingId={b.id} />
                  <p className="mt-2 text-xs text-white/50">
                    You can move or cancel until <LocalTime iso={b.cutoffAt} />.
                  </p>
                </div>
              </>
            ) : (
              <>
                {b.agenda && (
                  <div>
                    <h2 className="text-base font-semibold">What you would like to cover</h2>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-white/75">{b.agenda}</p>
                  </div>
                )}
                <p className="text-sm text-white/60">It is too close to the call to move or cancel it here. If something came up, write to the team.</p>
              </>
            )}
          </div>
        ) : (
          b.agenda && (
            <div className="mt-6">
              <h2 className="text-base font-semibold">What you wanted to cover</h2>
              <p className="mt-1 whitespace-pre-wrap text-sm text-white/75">{b.agenda}</p>
            </div>
          )
        )}
      </article>
      <p className="mt-6 text-xs leading-relaxed text-white/45">{settings.copy.wellnessNote}</p>
    </div>
  )
}
