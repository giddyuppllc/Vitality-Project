import Link from 'next/link'
import { ClipboardList, Lock } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { EXPERIENCE_OPTIONS, listMemberIntakes, listMyPlan, programAccess, type IntakeStatus } from '@/lib/vip/coaching/programs'
import { lowestProgramTier } from '@/lib/vip/coaching/settings'
import { GLOBAL_LINKS } from '@/lib/vip/links'
import { IntakeForm } from '@/components/vip/coaching'
import { LocalTime } from '@/components/vip/local-time'
import { EmptyState, PageHeader, TierBadge } from '@/components/vip/ui'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'My training plan' }

const STATUS: Record<IntakeStatus, string> = {
  NEW: 'Sent — the coaching team picks it up shortly',
  IN_PROGRESS: 'The coaching team is building your program',
  DELIVERED: 'Your program is ready',
  CLOSED: 'Closed',
}

/**
 * My training plan — the member's custom program(s) from the coaching team
 * and the training intake they are built from (Vital Plus and up by default,
 * /admin/vip/coaching/settings). The programs run on the normal Programs
 * pages (enrol, log workouts); only the member they were built for sees them.
 */
export default async function MyPlanPage() {
  const viewer = await requireVipPage('member')
  const [{ settings, eligible }, plan, intakes] = await Promise.all([programAccess(viewer), listMyPlan(viewer.userId), listMemberIntakes(viewer.userId)])
  const open = intakes.find((i) => i.status === 'NEW' || i.status === 'IN_PROGRESS') ?? null
  const latest = intakes[0] ?? null
  const opensAt = lowestProgramTier(settings)

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader art={art('hdr-programs')} title="My training plan" intro={settings.copy.planIntro} />

      <section aria-labelledby="plan-h" className="mb-6">
        <h2 id="plan-h" className="mb-3 text-base font-semibold">Your programs</h2>
        {plan.length === 0 ? (
          <EmptyState title="No custom program yet.">{eligible ? 'Send your training intake below and the coaching team builds one around you.' : 'Custom programs from the coaching team show here.'}</EmptyState>
        ) : (
          <ul className="grid gap-3" data-testid="my-plan">
            {plan.map((p) => (
              <li key={p.id}>
                <Link href={`/fitness/programs/${p.slug}`} className="vip-surface vip-focus flex items-start gap-3 p-4 hover:bg-white/[0.04]">
                  <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-brand-300" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-semibold">{p.title}</span>
                    {p.summary && <span className="mt-0.5 block text-sm text-white/60">{p.summary}</span>}
                    {p.note && <span className="mt-1 block whitespace-pre-wrap text-sm text-white/75">{p.note}</span>}
                    <span className="mt-1 block text-xs text-white/45">Built for you · open it to start or carry on</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {latest && (
        <p className="vip-surface mb-6 p-4 text-sm text-white/70" data-testid="intake-status">
          Your latest intake (<LocalTime iso={latest.createdAt.toISOString()} />): <span className="font-semibold text-white">{STATUS[latest.status]}</span>
        </p>
      )}

      {!eligible ? (
        <div className="vip-surface mb-6 p-5 text-sm text-white/70" data-testid="plan-locked">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-white">
            <Lock className="h-4 w-4 text-amber-200" aria-hidden="true" />
            {opensAt ? <>A custom training program is part of <TierBadge tier={opensAt} />{opensAt === 'PREMIUM' ? '' : ' and up'}</> : 'Custom training programs are not open right now.'}
          </p>
          {opensAt && (
            <a href={GLOBAL_LINKS.manageMembership()} className="vip-focus mt-2 inline-flex rounded font-semibold text-brand-300 hover:text-brand-200">See membership levels</a>
          )}
        </div>
      ) : open?.status === 'IN_PROGRESS' ? (
        <p className="vip-surface mb-6 p-5 text-sm text-white/70">The team is building from your intake now. Something changed? Write to the team and they will take it into account.</p>
      ) : (
        <div className="mb-6">
          <IntakeForm
            experienceOptions={EXPERIENCE_OPTIONS}
            updating={!!open}
            initial={
              open
                ? { goals: open.goals, experience: open.experience, equipment: open.equipment, daysPerWeek: open.daysPerWeek, sessionMinutes: open.sessionMinutes, limitations: open.limitations, notes: open.notes }
                : null
            }
          />
        </div>
      )}

      <p className="text-xs leading-relaxed text-white/45">{settings.copy.wellnessNote}</p>
    </div>
  )
}
