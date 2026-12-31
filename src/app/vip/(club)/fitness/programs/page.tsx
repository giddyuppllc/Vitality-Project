import Link from 'next/link'
import { Lock } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listPrograms } from '@/lib/vip/fitness/programs'
import { FIT_COPY } from '@/lib/vip/fitness/copy'
import { VIP_COPY } from '@/lib/vip/copy'
import { EmptyState, PageHeader, TierBadge } from '@/components/vip/ui'
import { FitnessTabs } from '@/components/vip/fitness/tabs'
import { Tag, WellnessNote } from '@/components/vip/fitness/bits'
import { art, artForProgram } from '@/lib/vip/art'
import { ArtCover } from '@/components/vip/art-image'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Programs' }

export default async function ProgramsPage() {
  const viewer = await requireVipPage('member')
  const [programs, mine] = await Promise.all([listPrograms(viewer.userId, viewer.accessTier), listPrograms(viewer.userId, viewer.accessTier, 'assigned')])
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader art={art('hdr-programs')} title={FIT_COPY.programs.title} intro={FIT_COPY.programs.intro} />
      <FitnessTabs />
      {mine.length > 0 && (
        <section aria-labelledby="my-plan-h" className="mb-6" data-testid="programs-my-plan">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="my-plan-h" className="text-base font-semibold">My plan</h2>
            <Link href="/coaching/plan" className="vip-focus rounded text-sm font-semibold text-brand-300 hover:text-brand-200">Training intake</Link>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {mine.map((p) => (
              <li key={p.id}>
                <Link href={`/fitness/programs/${p.slug}`} className="vip-surface vip-focus block p-4 hover:bg-white/[0.04]">
                  <span className="block font-semibold">{p.title}</span>
                  <span className="mt-1 block text-xs text-white/55">
                    Built for you · {p.weekCount} {p.weekCount === 1 ? 'week' : 'weeks'} · {p.trainingDays} sessions
                    {p.enrollment ? ` · ${p.enrollment.status === 'COMPLETED' ? 'completed' : p.enrollment.status === 'PAUSED' ? 'paused' : 'in progress'}` : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {programs.length === 0 ? (
        <EmptyState art={art('hdr-programs')} title={FIT_COPY.programs.empty.title}>{FIT_COPY.programs.empty.body}</EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {programs.map((p) => {
            const pct = p.enrollment && p.dayCount ? Math.round((p.enrollment.completed / p.dayCount) * 100) : 0
            return (
              <li key={p.id}>
                <Link href={`/fitness/programs/${p.slug}`} className="vip-surface vip-focus group block h-full overflow-hidden transition-colors hover:bg-white/[0.04]">
                  {p.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element -- admin-entered cover URL
                    <img src={p.coverImage} alt="" className="h-36 w-full object-cover" />
                  ) : (
                    <ArtCover art={artForProgram(p)}>
                      <span className="vip-kicker text-white/80" aria-hidden="true">
                        {p.weekCount} {p.weekCount === 1 ? 'week' : 'weeks'} · {p.trainingDays} sessions
                      </span>
                    </ArtCover>
                  )}
                  <div className="p-5">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="font-semibold leading-snug">{p.title}</h2>
                      {!p.allowed && <Lock className="mt-0.5 h-4 w-4 shrink-0 text-white/45" aria-label="Locked" />}
                    </div>
                    {p.summary && <p className="mt-1.5 line-clamp-2 text-sm text-white/60">{p.summary}</p>}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {p.level && <Tag>{p.level}</Tag>}
                      {p.minTier !== 'CLUB' && <TierBadge tier={p.minTier} />}
                      {p.enrollment?.status === 'ACTIVE' && <Tag>In progress</Tag>}
                      {p.enrollment?.status === 'PAUSED' && <Tag>Paused</Tag>}
                      {p.enrollment?.status === 'COMPLETED' && <Tag>Completed</Tag>}
                    </div>
                    {!p.allowed && <p className="mt-3 text-xs text-white/55">{VIP_COPY.events.requires} <TierBadge tier={p.minTier} /></p>}
                    {p.enrollment && p.allowed && (
                      <div
                        className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.08]"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct}
                        aria-label={`${p.title} progress`}
                      >
                        <div className="h-full rounded-full bg-brand-400" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <WellnessNote />
    </div>
  )
}
