import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { getTierLabels } from '@/lib/tier-benefits'
import { formatEventTime } from '@/lib/vip/emails'
import { assigneesByProgram, getIntake } from '@/lib/vip/coaching/programs'
import { getCoachingSettings } from '@/lib/vip/coaching/settings'
import { CoachingSubNav, CreatePlanForm, IntakeStatusForm, PlanActions } from '@/components/admin/vip/coaching-forms'

export const dynamic = 'force-dynamic'

/** One training intake: what the member wrote, their custom programs, and building a new one. */
export default async function AdminIntakePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const data = await getIntake(id)
  if (!data) notFound()
  const { intake: i, member, plans, earlier } = data
  const [names, { timeZone: tz }, assignees, programs, calls] = await Promise.all([
    getTierLabels(),
    getCoachingSettings(),
    assigneesByProgram(),
    prisma.vipProgram.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true, title: true } }),
    prisma.vipCoachingBooking.findMany({ where: { userId: i.userId }, orderBy: { startsAt: 'desc' }, take: 5, select: { id: true, startsAt: true, status: true } }),
  ])
  const rows: Array<[string, string | null]> = [
    ['Goals', i.goals],
    ['Training experience', i.experience],
    ['Equipment', i.equipment],
    ['Days a week', String(i.daysPerWeek)],
    ['Session length', i.sessionMinutes ? `${i.sessionMinutes} minutes` : null],
    ['Injuries or limitations (in their words)', i.limitations],
    ['Anything else', i.notes],
  ]
  return (
    <div>
      <CoachingSubNav />
      <Link href="/admin/vip/coaching/intakes" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> All intakes
      </Link>
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="min-w-0 space-y-6">
          <section className="glass rounded-2xl p-5" data-testid="intake-detail">
            <h2 className="text-lg font-semibold">
              <Link href={`/admin/vip/members/${member.id}`} className="hover:underline">{member.displayName}</Link>
            </h2>
            <p className="text-sm text-white/40">
              {member.email} · {member.tier === 'NONE' ? 'no active membership' : names[member.tier as 'CLUB']} · sent {formatEventTime(i.createdAt, tz)}
              {i.updatedAt.getTime() - i.createdAt.getTime() > 60_000 ? ` · updated ${formatEventTime(i.updatedAt, tz)}` : ''}
            </p>
            <dl className="mt-4 space-y-3 text-sm">
              {rows.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-white/40">{k}</dt>
                  <dd className="whitespace-pre-wrap text-white/85">{v || '—'}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-white/35">Limitations are the member&apos;s own words for training purposes. The team gives general fitness guidance, not medical advice.</p>
          </section>
          <section className="glass rounded-2xl p-5" data-testid="member-plans">
            <h2 className="font-semibold">Custom programs for this member</h2>
            {plans.length === 0 ? (
              <p className="mt-2 text-sm text-white/40">None yet. Build one with the form.</p>
            ) : (
              <ul className="mt-3 space-y-4">
                {plans.map((p) => (
                  <li key={p.programId} className="rounded-xl border border-white/5 p-3">
                    <p className="font-medium">
                      {p.title} <span className="text-xs text-white/40">· {p.published ? 'delivered' : 'draft'} · {p.days} days</span>
                    </p>
                    <div className="mt-2">
                      <PlanActions programId={p.programId} userId={i.userId} published={p.published} note={p.note} canRemove={(assignees.get(p.programId)?.length ?? 0) > 1} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {(calls.length > 0 || earlier.length > 0) && (
            <section className="glass rounded-2xl p-5 text-sm">
              {calls.length > 0 && (
                <>
                  <h2 className="font-semibold">Coaching calls</h2>
                  <ul className="mt-2 space-y-1">
                    {calls.map((c) => (
                      <li key={c.id}>
                        <Link href={`/admin/vip/coaching/bookings/${c.id}`} className="text-brand-300 hover:underline">{formatEventTime(c.startsAt, tz)}</Link>{' '}
                        <span className="text-white/40">· {c.status.toLowerCase().replace('_', '-')}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {earlier.length > 0 && (
                <>
                  <h2 className="mt-4 font-semibold">Earlier intakes</h2>
                  <ul className="mt-2 space-y-1">
                    {earlier.map((e) => (
                      <li key={e.id}>
                        <Link href={`/admin/vip/coaching/intakes/${e.id}`} className="text-brand-300 hover:underline">{formatEventTime(e.createdAt, tz)}</Link>{' '}
                        <span className="text-white/40">· {e.status.toLowerCase().replace('_', ' ')}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
        </div>
        <div className="space-y-6">
          <IntakeStatusForm id={i.id} status={i.status} teamNotes={i.teamNotes} />
          <CreatePlanForm
            userId={i.userId}
            intakeId={i.id}
            defaultTitle={`${member.displayName.split(' ')[0]}'s training program`}
            programs={programs.map((p) => ({ id: p.id, title: p.title, private: assignees.has(p.id) }))}
          />
        </div>
      </div>
    </div>
  )
}
