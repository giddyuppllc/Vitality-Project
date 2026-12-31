import Link from 'next/link'
import { ChevronLeft, ChevronRight, ClipboardList } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { getFitnessPrefs, todayIn } from '@/lib/vip/fitness/profile'
import { addDays, fmtDate, isValidDate } from '@/lib/vip/fitness/dates'
import { nutritionAccess } from '@/lib/vip/nutrition/access'
import { adherenceWindow, dayLog, EDIT_WINDOW_DAYS } from '@/lib/vip/nutrition/log'
import { planMeals } from '@/lib/vip/nutrition/plans'
import { latestIntake } from '@/lib/vip/nutrition/intake'
import { fmtNum } from '@/lib/vip/fitness/units'
import { PageHeader } from '@/components/vip/ui'
import { FitnessTabs } from '@/components/vip/fitness/tabs'
import { SectionTitle } from '@/components/vip/fitness/bits'
import { BarChart, Stat } from '@/components/vip/fitness/charts'
import { EnergyRing, MacroBar, NutritionNote, NutritionSubNav, NutritionUpgradeCard } from '@/components/vip/nutrition/bits'
import { AddFood, CopyYesterday, DayNotes, EntryRow, TrainingDayToggle, WaterControl } from '@/components/vip/nutrition/tracker'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Nutrition' }

const DEFAULT_SLOTS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks']

export default async function NutritionPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const viewer = await requireVipPage('member')
  const access = await nutritionAccess(viewer)
  const header = <PageHeader art={art('hdr-lifestyle')} title="Nutrition" intro="Your plan, your daily targets and a quick food log." />
  if (!access.open) {
    return (
      <div className="mx-auto max-w-4xl">
        {header}
        <FitnessTabs />
        <NutritionUpgradeCard lowest={access.lowest} />
        <NutritionNote />
      </div>
    )
  }

  const prefs = await getFitnessPrefs(viewer.userId)
  const today = todayIn(prefs.timeZone)
  const { date: raw } = await searchParams
  const min = addDays(today, -EDIT_WINDOW_DAYS)
  const date = raw && isValidDate(raw) && raw <= today && raw >= min ? raw : today
  const [log, week, intake] = await Promise.all([dayLog(viewer.userId, date), adherenceWindow(viewer.userId, today, 7), latestIntake(viewer.userId)])
  const t = log.targets
  const slotsFromPlan = log.plan ? planMeals(log.plan).map((m) => m.name) : []
  const slots = [...new Set([...(slotsFromPlan.length ? slotsFromPlan : DEFAULT_SLOTS), ...log.entries.map((e) => e.slot)])]
  const isToday = date === today

  return (
    <div className="mx-auto max-w-4xl">
      {header}
      <FitnessTabs />
      <NutritionSubNav current="/nutrition" />

      {!log.plan && (
        <section className="vip-surface mb-4 flex flex-wrap items-center gap-3 p-4">
          <ClipboardList className="h-5 w-5 shrink-0 text-brand-300" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-white/75">
            {intake && intake.status !== 'DELIVERED'
              ? 'Your coach has your intake and is building your plan. You can log food in the meantime.'
              : 'Your coach builds your plan and targets from a short intake form. You can log food any time.'}
          </p>
          {(!intake || intake.status === 'DELIVERED') && (
            <Link href="/nutrition/intake" className="vip-focus inline-flex min-h-11 items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">
              Start my intake
            </Link>
          )}
        </section>
      )}

      <div className="mb-3 flex items-center justify-between gap-2">
        <Link href={`/nutrition?date=${addDays(date, -1)}`} className="vip-focus grid h-11 w-11 place-items-center rounded-xl border border-white/10 hover:bg-white/[0.05]" aria-label="Previous day" prefetch={false}>
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </Link>
        <h2 className="text-center text-base font-semibold">{isToday ? 'Today' : fmtDate(date, { weekday: 'long', month: 'short', day: 'numeric' })}</h2>
        {isToday ? (
          <span className="h-11 w-11" aria-hidden="true" />
        ) : (
          <Link href={`/nutrition?date=${addDays(date, 1)}`} className="vip-focus grid h-11 w-11 place-items-center rounded-xl border border-white/10 hover:bg-white/[0.05]" aria-label="Next day" prefetch={false}>
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        )}
      </div>

      <section className="vip-surface-strong p-5" aria-label="Totals against your targets">
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
          <EnergyRing value={log.totals.kcal} target={t?.kcal ?? null} />
          <div className="w-full flex-1 space-y-3">
            <MacroBar label="Protein" value={log.totals.protein} target={t?.protein || null} tone="bg-brand-400" />
            <MacroBar label="Carbs" value={log.totals.carbs} target={t?.carbs || null} tone="bg-[#d4b26a]" />
            <MacroBar label="Fat" value={log.totals.fat} target={t?.fat || null} tone="bg-rose-400/80" />
            <WaterControl date={date} units={prefs.units} waterMl={log.day?.waterMl ?? null} targetMl={t?.waterMl ?? null} />
          </div>
        </div>
        {log.plan?.trainingTargets && (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-white/60">
            <TrainingDayToggle date={date} on={log.trainingDay} auto={log.trainingDayAuto} />
            <span>Your plan has separate targets for training days.</span>
          </div>
        )}
      </section>

      <SectionTitle action={<CopyYesterday date={date} />}>Food log</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <section className="vip-surface min-w-0 p-5" aria-label="Logged food">
          {log.entries.length === 0 ? (
            <p className="text-sm text-white/60">Nothing logged {isToday ? 'yet today' : 'this day'}.</p>
          ) : (
            slots
              .filter((s) => log.entries.some((e) => e.slot === s))
              .map((s) => {
                const items = log.entries.filter((e) => e.slot === s)
                const kcal = items.reduce((a, e) => a + e.kcal, 0)
                return (
                  <div key={s} className="mb-3 last:mb-0">
                    <h3 className="flex items-baseline justify-between text-sm font-semibold text-white/80">
                      {s} <span className="tabular-nums text-white/55">{fmtNum(kcal, 0)} kcal</span>
                    </h3>
                    <ul className="divide-y divide-white/[0.06]">
                      {items.map((e) => (
                        <EntryRow key={e.id} editable entry={e} />
                      ))}
                    </ul>
                  </div>
                )
              })
          )}
        </section>
        <section className="vip-surface min-w-0 p-5" aria-label="Add food">
          <AddFood key={date} date={date} slots={slots} defaultSlot={slots[0]} />
        </section>
      </div>

      <section className="vip-surface mt-4 p-5">
        <DayNotes key={date} date={date} notes={log.day?.notes ?? null} />
      </section>

      <SectionTitle>Last 7 days</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section className="vip-surface min-w-0 p-5">
          <h3 className="mb-1 text-sm font-semibold">Energy (kcal)</h3>
          <BarChart
            caption="Energy logged per day, last 7 days"
            data={week.days.map((d) => ({
              label: fmtDate(d.date, { weekday: 'short' }),
              value: d.totals.kcal,
              display: `${fmtNum(d.totals.kcal, 0)} kcal${d.targets ? ` of ${d.targets.kcal}` : ''}${d.onTarget ? ', on target' : ''}`,
            }))}
          />
          <ol className="mt-3 grid grid-cols-7 gap-1.5" aria-label="Days on target">
            {week.days.map((d) => (
              <li
                key={d.date}
                className={`grid h-8 place-items-center rounded-lg text-[11px] ${d.onTarget ? 'bg-emerald-500/60 text-white' : d.logged ? 'bg-white/[0.09] text-white/70' : 'bg-white/[0.04] text-white/40'}`}
                title={`${fmtDate(d.date)}: ${d.onTarget ? 'on target' : d.logged ? 'logged' : 'nothing logged'}`}
              >
                <span className="sr-only">
                  {fmtDate(d.date)}: {d.onTarget ? 'on target' : d.logged ? 'logged' : 'nothing logged'}
                </span>
                <span aria-hidden="true">{Number(d.date.slice(8))}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-white/50">Green = within 10% of your energy target with at least 90% of your protein.</p>
        </section>
        <div className="grid grid-cols-2 content-start gap-3">
          <Stat label="On target" value={`${week.summary.onTargetDays}/7`} sub={`${week.summary.loggedDays} days logged`} />
          <Stat label="Avg energy" value={week.summary.avg ? fmtNum(week.summary.avg.kcal, 0) : '—'} sub="kcal on logged days" />
          <Stat label="Avg protein" value={week.summary.avg ? `${fmtNum(week.summary.avg.protein, 0)} g` : '—'} />
          <Stat label="Avg carbs / fat" value={week.summary.avg ? `${fmtNum(week.summary.avg.carbs, 0)} / ${fmtNum(week.summary.avg.fat, 0)}` : '—'} sub="grams" />
        </div>
      </div>
      <NutritionNote />
    </div>
  )
}
