import Link from 'next/link'
import { requireVipPage } from '@/lib/vip/page-gate'
import { getFitnessPrefs, todayIn } from '@/lib/vip/fitness/profile'
import { fmtDate } from '@/lib/vip/fitness/dates'
import { fmtNum, fromMl, waterUnit } from '@/lib/vip/fitness/units'
import { nutritionAccess } from '@/lib/vip/nutrition/access'
import { activePlan, planHistory, planMeals } from '@/lib/vip/nutrition/plans'
import { renderLessonMarkdown } from '@/lib/vip/text'
import { PageHeader } from '@/components/vip/ui'
import { FitnessTabs } from '@/components/vip/fitness/tabs'
import { SectionTitle } from '@/components/vip/fitness/bits'
import { Stat } from '@/components/vip/fitness/charts'
import { NutritionNote, NutritionSubNav, NutritionUpgradeCard } from '@/components/vip/nutrition/bits'
import { LogSuggestion } from '@/components/vip/nutrition/forms'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'My nutrition plan' }

export default async function NutritionPlanPage() {
  const viewer = await requireVipPage('member')
  const access = await nutritionAccess(viewer)
  const header = <PageHeader art={art('hdr-lifestyle')} title="My nutrition plan" intro="The targets and meal structure your coach set for you." />
  if (!access.open) {
    return (
      <div className="mx-auto max-w-4xl">
        {header}
        <FitnessTabs />
        <NutritionUpgradeCard lowest={access.lowest} />
      </div>
    )
  }
  const prefs = await getFitnessPrefs(viewer.userId)
  const today = todayIn(prefs.timeZone)
  const [plan, history] = await Promise.all([activePlan(viewer.userId), planHistory(viewer.userId)])
  const meals = plan ? planMeals(plan) : []
  const water = (ml: number | null) => (ml ? `${fmtNum(fromMl(ml, prefs.units), 0)} ${waterUnit(prefs.units)}` : '—')

  return (
    <div className="mx-auto max-w-4xl">
      {header}
      <FitnessTabs />
      <NutritionSubNav current="/nutrition/plan" />
      {!plan ? (
        <section className="vip-surface p-6 text-center">
          <p className="font-semibold">No plan yet</p>
          <p className="mt-2 text-sm text-white/60">Your coach builds your plan from your intake form.</p>
          <Link href="/nutrition/intake" className="vip-focus mt-4 inline-flex min-h-11 items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">
            Go to my intake
          </Link>
        </section>
      ) : (
        <>
          <section className="vip-surface-strong p-5">
            <p className="vip-kicker">Version {plan.version}{plan.startDate ? ` · from ${fmtDate(plan.startDate, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}</p>
            <h2 className="mt-1 text-xl font-semibold">{plan.title}</h2>
            <h3 className="mb-2 mt-4 text-sm font-semibold text-white/80">{plan.trainingTargets ? 'Rest-day targets' : 'Daily targets'}</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Stat label="Energy" value={`${plan.kcal.toLocaleString('en-US')}`} sub="kcal" />
              <Stat label="Protein" value={`${plan.protein} g`} />
              <Stat label="Carbs" value={`${plan.carbs} g`} />
              <Stat label="Fat" value={`${plan.fat} g`} />
              <Stat label="Water" value={water(plan.waterMl)} />
            </div>
            {plan.trainingTargets && (
              <>
                <h3 className="mb-2 mt-4 text-sm font-semibold text-white/80">Training-day targets</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="Energy" value={`${(plan.trainingKcal ?? plan.kcal).toLocaleString('en-US')}`} sub="kcal" />
                  <Stat label="Protein" value={`${plan.trainingProtein ?? plan.protein} g`} />
                  <Stat label="Carbs" value={`${plan.trainingCarbs ?? plan.carbs} g`} />
                  <Stat label="Fat" value={`${plan.trainingFat ?? plan.fat} g`} />
                </div>
              </>
            )}
          </section>

          {plan.coachNotes && (
            <>
              <SectionTitle>From your coach</SectionTitle>
              <section className="vip-surface p-5">
                <div className="vip-prose" dangerouslySetInnerHTML={{ __html: renderLessonMarkdown(plan.coachNotes) }} />
              </section>
            </>
          )}

          {meals.length > 0 && (
            <>
              <SectionTitle>Your meals</SectionTitle>
              <ul className="grid gap-3 sm:grid-cols-2">
                {meals.map((m, i) => (
                  <li key={i} className="vip-surface p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-semibold">{m.name}</h3>
                      {m.time && <span className="text-xs text-white/55">{m.time}</span>}
                    </div>
                    {m.notes && <p className="mt-1 whitespace-pre-line text-sm text-white/65">{m.notes}</p>}
                    {m.items.length > 0 && (
                      <ul className="mt-2 space-y-1.5">
                        {m.items.map((it, j) => (
                          <li key={j} className="flex items-center justify-between gap-2 text-sm">
                            <span className="min-w-0 truncate text-white/80">
                              {it.quantity !== 1 ? `${fmtNum(it.quantity, 2)} × ` : ''}
                              {it.name}
                            </span>
                            <LogSuggestion kind={it.kind} id={it.id} quantity={it.quantity} slot={m.name} date={today} name={it.name} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {history.length > 1 && (
        <>
          <SectionTitle>Earlier versions</SectionTitle>
          <ul className="vip-surface divide-y divide-white/[0.06] px-5">
            {history
              .filter((p) => p.id !== plan?.id)
              .map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm">
                  <span>
                    <span className="font-medium">v{p.version}</span> · {p.title}
                  </span>
                  <span className="tabular-nums text-white/55">
                    {p.kcal.toLocaleString('en-US')} kcal · P {p.protein} · C {p.carbs} · F {p.fat} · {fmtDate(p.createdAt.toISOString().slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </li>
              ))}
          </ul>
        </>
      )}
      <NutritionNote />
    </div>
  )
}
