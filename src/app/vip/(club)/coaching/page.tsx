import Link from 'next/link'
import { CalendarClock, Lock } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { AGENDA_MAX, listActiveCoaches, listMemberBookings, monthUsage, type MemberBooking } from '@/lib/vip/coaching/bookings'
import { getCoachingSettings, lowestCallsTier } from '@/lib/vip/coaching/settings'
import { teamLineAccess } from '@/lib/vip/team-line'
import { getVipSetting } from '@/lib/vip/settings'
import { getTierLabels } from '@/lib/tier-benefits'
import { GLOBAL_LINKS } from '@/lib/vip/links'
import { BookingPicker } from '@/components/vip/coaching'
import { LocalTime } from '@/components/vip/local-time'
import { EmptyState, PageHeader, TierBadge } from '@/components/vip/ui'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Coaching calls' }

const STATUS: Record<MemberBooking['status'], string> = { PENDING: 'Waiting for the team to confirm', CONFIRMED: 'Confirmed', COMPLETED: 'Done', NO_SHOW: 'Missed', CANCELLED: 'Cancelled' }

function CallRow({ b }: { b: MemberBooking }) {
  return (
    <li>
      <Link href={`/coaching/${b.id}`} className="vip-focus flex items-start gap-3 p-4 hover:bg-white/[0.03]">
        <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-brand-300" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold"><LocalTime iso={b.startsAt} /></span>
          <span className="mt-0.5 block text-sm text-white/60">
            With {b.coach.name} · {STATUS[b.status]}
            {b.memberNotes ? ' · notes from your coach' : ''}
          </span>
        </span>
      </Link>
    </li>
  )
}

/**
 * Coaching calls — 1-on-1 calls with a coach, within the monthly allowance of
 * the member's level (/admin/vip/coaching/settings; Vital Elite: 2 a month).
 * Member gate: a member paused from the community still gets their calls.
 */
export default async function CoachingPage() {
  const viewer = await requireVipPage('member')
  const settings = await getCoachingSettings()
  const [usage, coaches, { upcoming, past }, names, team, replyTo] = await Promise.all([
    monthUsage(viewer.userId, viewer.accessTier, new Date(), settings),
    listActiveCoaches(),
    listMemberBookings(viewer.userId),
    getTierLabels(),
    teamLineAccess(viewer),
    getVipSetting('vip.emailReplyTo'),
  ])
  const opensAt = lowestCallsTier(settings)

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader art={art('hdr-fitness')} title="Coaching calls" intro={settings.copy.callsIntro} />

      {usage.allowance <= 0 ? (
        <div className="vip-surface mb-6 p-5 text-sm text-white/70" data-testid="coaching-locked">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-white">
            <Lock className="h-4 w-4 text-amber-200" aria-hidden="true" />
            {opensAt ? <>One-on-one coaching calls are part of <TierBadge tier={opensAt} /></> : 'One-on-one coaching calls are not open right now.'}
          </p>
          {opensAt && (
            <p className="mt-1">
              {names[opensAt]} includes {settings.allowance[opensAt]} {settings.allowance[opensAt] === 1 ? 'call' : 'calls'} a month.{' '}
              <a href={GLOBAL_LINKS.manageMembership()} className="vip-focus rounded font-semibold text-brand-300 hover:text-brand-200">See membership levels</a>
            </p>
          )}
        </div>
      ) : (
        <section className="vip-surface-strong mb-6 p-5" aria-labelledby="book-h">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="book-h" className="text-lg font-semibold">Book a call</h2>
            <p className="text-sm text-white/70" data-testid="calls-left">
              <span className="font-semibold text-white">{usage.remaining}</span> of {usage.allowance} {usage.allowance === 1 ? 'call' : 'calls'} left for {usage.label}
            </p>
          </div>
          {usage.remaining === 0 && (
            <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-white/70" data-testid="calls-used">
              <p>You have used this month&apos;s calls. You can still book a time next month below.</p>
              {usage.extraContact && (
                <p className="mt-1">
                  {settings.copy.extraNote}{' '}
                  {team.open ? (
                    <Link href="/team-line" className="vip-focus rounded font-semibold text-brand-300 hover:text-brand-200">Write on the Team line</Link>
                  ) : (
                    <a href={`mailto:${replyTo}`} className="vip-focus rounded font-semibold text-brand-300 hover:text-brand-200">{replyTo}</a>
                  )}
                </p>
              )}
            </div>
          )}
          <div className="mt-5">
            {coaches.length === 0 ? (
              <p className="text-sm text-white/60">No coaches are taking bookings right now. Check back soon.</p>
            ) : (
              <BookingPicker coaches={coaches} agendaMax={AGENDA_MAX} />
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="up-h" className="mb-6">
        <h2 id="up-h" className="mb-3 text-base font-semibold">Upcoming calls</h2>
        {upcoming.length === 0 ? (
          <EmptyState title="No upcoming calls.">{usage.allowance > 0 ? 'Pick a time above and it shows here.' : 'Calls you book show here.'}</EmptyState>
        ) : (
          <ul className="vip-surface divide-y divide-white/[0.06]" data-testid="upcoming-calls">
            {upcoming.map((b) => <CallRow key={b.id} b={b} />)}
          </ul>
        )}
      </section>

      {past.length > 0 && (
        <section aria-labelledby="past-h" className="mb-6">
          <h2 id="past-h" className="mb-3 text-base font-semibold">Past and cancelled calls</h2>
          <ul className="vip-surface divide-y divide-white/[0.06]" data-testid="past-calls">
            {past.map((b) => <CallRow key={b.id} b={b} />)}
          </ul>
        </section>
      )}

      <p className="text-xs leading-relaxed text-white/45">{settings.copy.wellnessNote}</p>
    </div>
  )
}
