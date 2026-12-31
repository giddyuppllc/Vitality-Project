import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { getTierLabels } from '@/lib/tier-benefits'
import { formatEventTime } from '@/lib/vip/emails'
import { assigneesByProgram, listIntakes, type IntakeStatus } from '@/lib/vip/coaching/programs'
import { getCoachingSettings } from '@/lib/vip/coaching/settings'
import { CoachingSubNav, CreatePlanForm } from '@/components/admin/vip/coaching-forms'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

type F = IntakeStatus | 'OPEN' | 'ALL'
const FILTERS: Array<{ key: F; label: string }> = [
  { key: 'OPEN', label: 'To build' },
  { key: 'NEW', label: 'New' },
  { key: 'IN_PROGRESS', label: 'In progress' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'CLOSED', label: 'Closed' },
  { key: 'ALL', label: 'All' },
]
const STATUS: Record<IntakeStatus, string> = { NEW: 'New', IN_PROGRESS: 'In progress', DELIVERED: 'Delivered', CLOSED: 'Closed' }

/** The training intake queue + every custom program, and a form to build one for any member. */
export default async function AdminIntakesPage({ searchParams }: { searchParams?: Promise<{ status?: string }> } = {}) {
  await requireAdminPage()
  const sp = (await searchParams) ?? {}
  const filter: F = FILTERS.some((f) => f.key === sp.status) ? (sp.status as F) : 'OPEN'
  const [intakes, names, { timeZone: tz }, assignees, programs] = await Promise.all([
    listIntakes(filter),
    getTierLabels(),
    getCoachingSettings(),
    assigneesByProgram(),
    prisma.vipProgram.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true, title: true, published: true } }),
  ])
  const privatePrograms = programs.filter((p) => assignees.has(p.id))
  return (
    <div>
      <CoachingSubNav />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="min-w-0 space-y-6">
          <section className="glass rounded-2xl p-5">
            <h2 className="font-semibold">Training intakes</h2>
            <p className="mt-1 text-sm text-white/40">What members tell the team before a custom program is built. Who can send one is set on Levels &amp; copy.</p>
            <nav className="mt-4 flex flex-wrap gap-1" aria-label="Filter">
              {FILTERS.map((f) => (
                <Link
                  key={f.key}
                  href={f.key === 'OPEN' ? '/admin/vip/coaching/intakes' : `/admin/vip/coaching/intakes?status=${f.key}`}
                  aria-current={filter === f.key ? 'page' : undefined}
                  className={cn('rounded-lg px-3 py-1.5 text-sm', filter === f.key ? 'bg-brand-500/20 text-white' : 'text-white/50 hover:text-white')}
                >
                  {f.label}
                </Link>
              ))}
            </nav>
            {intakes.length === 0 ? (
              <p className="mt-6 text-sm text-white/30">{filter === 'OPEN' ? 'Nothing waiting to be built.' : 'No intakes here.'}</p>
            ) : (
              <ul className="mt-4 divide-y divide-white/5" data-testid="intake-queue">
                {intakes.map((i) => (
                  <li key={i.id}>
                    <Link href={`/admin/vip/coaching/intakes/${i.id}`} className="block py-3 hover:bg-white/[0.02]">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-medium">{i.member.displayName}</p>
                        <span className="text-xs text-white/40">{formatEventTime(i.createdAt, tz)}</span>
                      </div>
                      <p className="text-xs text-white/40">
                        {i.member.email} · {i.member.tier === 'NONE' ? 'no active membership' : names[i.member.tier as 'CLUB']} · {STATUS[i.status]} · {i.daysPerWeek} days a week · {i.experience}
                      </p>
                      <p className="mt-1 line-clamp-2 text-sm text-white/60">{i.goals}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="glass rounded-2xl p-5">
            <h2 className="font-semibold">Custom programs</h2>
            <p className="mt-1 text-sm text-white/40">Private programs: only the members listed see them.</p>
            {privatePrograms.length === 0 ? (
              <p className="mt-3 text-sm text-white/40">No custom programs yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/5 text-sm" data-testid="private-programs">
                {privatePrograms.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <Link href={`/admin/vip/fitness/programs/${p.id}`} className="font-medium hover:underline">{p.title}</Link>{' '}
                      <span className="text-white/40">· {p.published ? 'delivered' : 'draft'} · for {(assignees.get(p.id) ?? []).join(', ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <CreatePlanForm programs={programs.map((p) => ({ id: p.id, title: p.title, private: assignees.has(p.id) }))} />
      </div>
    </div>
  )
}
