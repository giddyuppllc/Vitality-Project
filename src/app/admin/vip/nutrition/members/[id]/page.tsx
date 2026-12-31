import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { getFitnessPrefs, todayIn } from '@/lib/vip/fitness/profile'
import { addDays, fmtDate } from '@/lib/vip/fitness/dates'
import { getNutritionTiers, nutritionOpen } from '@/lib/vip/nutrition/access'
import { memberCards } from '@/lib/vip/nutrition/admin-view'
import { adherenceWindow } from '@/lib/vip/nutrition/log'
import { listTemplates, planHistory } from '@/lib/vip/nutrition/plans'
import { planPickOptions, planValues } from '@/lib/vip/nutrition/pick-options'
import { BarChart } from '@/components/vip/fitness/charts'
import { CloneTemplateForm, IntakeControls, NutritionAdminNav, PlanActionButton, PlanEditor } from '@/components/admin/vip/nutrition-forms'
import { TierName } from '@/components/tier-labels'
import type { TierKey } from '@/lib/membership-tiers'
import type { MembershipTier } from '@prisma/client'

export const dynamic = 'force-dynamic'

const pct = (x: number) => `${Math.round(x * 100)}%`

/** Coach view for one member: adherence, recent logs, plan versions, intakes, Team line. */
export default async function AdminNutritionMemberPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const card = (await memberCards([id])).get(id)
  if (!card) notFound()
  const prefs = await getFitnessPrefs(id)
  const today = todayIn(prefs.timeZone)
  const [tiers, plans, window28, recent, dayRows, intakes, threads, templates, options] = await Promise.all([
    getNutritionTiers(),
    planHistory(id),
    adherenceWindow(id, today, 28),
    prisma.vipNutritionEntry.findMany({ where: { userId: id, date: { gte: addDays(today, -6), lte: today } }, orderBy: [{ date: 'desc' }, { createdAt: 'asc' }], take: 300 }),
    prisma.vipNutritionDay.findMany({ where: { userId: id, date: { gte: addDays(today, -6), lte: today } } }),
    prisma.vipNutritionIntake.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.vipTeamThread.findMany({ where: { userId: id }, orderBy: { lastMessageAt: 'desc' }, take: 10, select: { id: true, subject: true, status: true, lastMessageAt: true } }),
    listTemplates(),
    planPickOptions(),
  ])
  const active = plans.find((p) => p.active) ?? null
  const eligible = nutritionOpen(tiers, (card.status === 'ACTIVE' ? card.tier : 'NONE') as MembershipTier)
  const last7 = window28.days.slice(-7)
  const s7 = { on: last7.filter((d) => d.onTarget).length, logged: last7.filter((d) => d.logged).length }
  const byDate = new Map<string, typeof recent>()
  for (const e of recent) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e])
  const notes = new Map(dayRows.map((d) => [d.date, d]))

  return (
    <div>
      <NutritionAdminNav />
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{card.name}</h2>
          <p className="text-sm text-white/50">
            {card.email} · {card.tier === 'NONE' ? 'No membership' : <TierName tier={card.tier as TierKey} />}
            {card.status && card.status !== 'ACTIVE' ? ` (${card.status.toLowerCase().replace('_', ' ')})` : ''}
          </p>
          {!eligible && <p className="mt-1 text-xs text-amber-300">This member&apos;s level doesn&apos;t include nutrition right now; they see an upgrade card. Plans you save are kept for them.</p>}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href={`/admin/vip/members/${id}`} className="rounded-xl bg-white/5 px-3 py-2 text-white/80 hover:bg-white/10">
            Member record
          </Link>
          <Link href="/admin/vip/team-line" className="rounded-xl bg-white/5 px-3 py-2 text-white/80 hover:bg-white/10">
            Team line inbox
          </Link>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <section className="space-y-4">
          <div className="glass rounded-2xl p-5">
            <h3 className="mb-2 font-semibold">Adherence</h3>
            <div className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <p className="text-xl font-bold">{s7.on}/7</p>
                <p className="text-xs text-white/50">on target, last 7 days</p>
              </div>
              <div>
                <p className="text-xl font-bold">{pct(window28.summary.adherence)}</p>
                <p className="text-xs text-white/50">on target, last 28 days</p>
              </div>
              <div>
                <p className="text-xl font-bold">{window28.summary.loggedDays}/28</p>
                <p className="text-xs text-white/50">days logged</p>
              </div>
              <div>
                <p className="text-xl font-bold">{window28.summary.avg ? window28.summary.avg.kcal.toLocaleString('en-US') : '—'}</p>
                <p className="text-xs text-white/50">avg kcal (P {window28.summary.avg ? Math.round(window28.summary.avg.protein) : '—'} g)</p>
              </div>
            </div>
            <BarChart
              caption="Energy logged per day, last 28 days"
              data={window28.days.map((d) => ({ label: fmtDate(d.date, { month: 'numeric', day: 'numeric' }), value: d.totals.kcal, display: `${d.totals.kcal} kcal${d.targets ? ` of ${d.targets.kcal}` : ''}${d.onTarget ? ', on target' : ''}` }))}
            />
            <ol className="mt-3 grid grid-cols-7 gap-1" aria-label="Days on target, last 28 days">
              {window28.days.map((d) => (
                <li key={d.date} title={`${fmtDate(d.date)}: ${d.onTarget ? 'on target' : d.logged ? 'logged' : 'nothing logged'}`} className={`h-6 rounded ${d.onTarget ? 'bg-emerald-500/60' : d.logged ? 'bg-white/15' : 'bg-white/[0.04]'}`}>
                  <span className="sr-only">
                    {fmtDate(d.date)}: {d.onTarget ? 'on target' : d.logged ? 'logged' : 'nothing logged'}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-white/45">On target = energy within 10% of that day&apos;s target and protein at least 90% of target.</p>
          </div>

          <div className="glass rounded-2xl p-5">
            <h3 className="mb-2 font-semibold">Recent logs (7 days)</h3>
            {byDate.size === 0 ? (
              <p className="text-sm text-white/50">Nothing logged in the last 7 days.</p>
            ) : (
              <div className="space-y-4">
                {[...byDate.entries()].map(([date, items]) => {
                  const w = window28.days.find((d) => d.date === date)
                  const n = notes.get(date)
                  return (
                    <div key={date}>
                      <p className="flex justify-between text-sm font-medium">
                        {fmtDate(date)}
                        <span className="tabular-nums text-white/55">
                          {w?.totals.kcal ?? 0}
                          {w?.targets ? ` / ${w.targets.kcal}` : ''} kcal · P {w?.totals.protein ?? 0}
                          {w?.targets ? ` / ${w.targets.protein}` : ''} g
                        </span>
                      </p>
                      <ul className="mt-1 text-xs text-white/60">
                        {items.map((e) => (
                          <li key={e.id}>
                            <span className="text-white/40">{e.slot}:</span> {e.name} {e.source !== 'QUICK' ? `×${e.quantity}` : ''} — {Math.round(e.kcal)} kcal
                          </li>
                        ))}
                      </ul>
                      {n?.notes && <p className="mt-1 whitespace-pre-line text-xs italic text-white/50">“{n.notes}”</p>}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="glass rounded-2xl p-5">
            <h3 className="mb-2 font-semibold">Intakes</h3>
            {intakes.length === 0 ? (
              <p className="text-sm text-white/50">No intake sent yet.</p>
            ) : (
              <ul className="space-y-4">
                {intakes.map((i) => (
                  <li key={i.id} className="grid gap-3 rounded-xl border border-white/10 p-3 sm:grid-cols-[1fr_14rem]">
                    <div className="text-sm">
                      <p className="text-xs text-white/45">{i.createdAt.toISOString().slice(0, 10)}</p>
                      <p className="mt-1 whitespace-pre-line text-white/80">{i.goals}</p>
                      {i.allergies && <p className="mt-1 text-xs text-amber-200">Allergies / intolerances: {i.allergies}</p>}
                      {i.dislikes && <p className="mt-1 text-xs text-white/60">Avoids: {i.dislikes}</p>}
                      {i.preferences && <p className="mt-1 text-xs text-white/60">Enjoys: {i.preferences}</p>}
                      {i.mealsPerDay && <p className="mt-1 text-xs text-white/60">Meals a day: {i.mealsPerDay}</p>}
                      {i.schedule && <p className="mt-1 whitespace-pre-line text-xs text-white/60">Typical day: {i.schedule}</p>}
                      {i.notes && <p className="mt-1 whitespace-pre-line text-xs text-white/60">Also: {i.notes}</p>}
                    </div>
                    <IntakeControls id={i.id} status={i.status} adminNotes={i.adminNotes} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="glass rounded-2xl p-5">
            <h3 className="mb-2 font-semibold">Team line</h3>
            {threads.length === 0 ? (
              <p className="text-sm text-white/50">No Team line conversations with this member.</p>
            ) : (
              <ul className="divide-y divide-white/5 text-sm">
                {threads.map((t) => (
                  <li key={t.id} className="flex justify-between gap-2 py-2">
                    <Link href={`/admin/vip/team-line/${t.id}`} className="truncate text-brand-300 hover:text-brand-200">
                      {t.subject}
                    </Link>
                    <span className="shrink-0 text-xs text-white/45">
                      {t.status === 'CLOSED' ? 'Closed' : 'Open'} · {t.lastMessageAt.toISOString().slice(0, 10)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="space-y-4">
          <div className="glass space-y-3 rounded-2xl p-5">
            <h3 className="font-semibold">Current plan</h3>
            {active ? (
              <div className="text-sm">
                <p>
                  <span className="font-medium">{active.title}</span> <span className="text-white/45">v{active.version}{active.startDate ? ` · from ${active.startDate}` : ''}</span>
                </p>
                <p className="tabular-nums text-white/60">
                  {active.kcal} kcal · P {active.protein} · C {active.carbs} · F {active.fat}
                  {active.waterMl ? ` · water ${active.waterMl} ml` : ''}
                  {active.trainingTargets ? ` · training ${active.trainingKcal ?? active.kcal} kcal / C ${active.trainingCarbs ?? active.carbs}` : ''}
                </p>
                <div className="mt-2">
                  <PlanActionButton body={{ op: 'plan.deactivate', userId: id }} text="Switch plan off" confirmText="Switch this member's plan off? It stays in the history." />
                </div>
              </div>
            ) : (
              <p className="text-sm text-white/50">No active plan.</p>
            )}
            <CloneTemplateForm userId={id} templates={templates.map((t) => ({ id: t.id, title: t.title }))} />
          </div>
          <PlanEditor key={active?.id ?? 'none'} mode="member" userId={id} initial={active ? planValues(active) : undefined} options={options} startOpen={!active} />
          <div className="glass rounded-2xl p-5">
            <h3 className="mb-2 font-semibold">Plan history</h3>
            {plans.length === 0 ? (
              <p className="text-sm text-white/50">No versions yet.</p>
            ) : (
              <ul className="divide-y divide-white/5 text-sm">
                {plans.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">v{p.version}</span> {p.title} {p.active && <span className="ml-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] uppercase text-emerald-200">Active</span>}
                      <span className="block text-xs tabular-nums text-white/50">
                        {p.kcal} kcal · P {p.protein} · C {p.carbs} · F {p.fat} · saved {p.createdAt.toISOString().slice(0, 10)}
                      </span>
                    </span>
                    {!p.active && <PlanActionButton body={{ op: 'plan.restore', planId: p.id }} text="Make active again" confirmText={`Restore v${p.version} as a new version?`} />}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
