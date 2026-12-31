/**
 * Nutrition math — pure, no database. Every food's macros are per ONE
 * serving; a quantity is a number of servings.
 */

export interface Macros {
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber: number | null
}

export interface Targets {
  kcal: number
  protein: number
  carbs: number
  fat: number
  waterMl: number | null
}

export const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: null }

const r1 = (n: number) => Math.round(n * 10) / 10

/** Round for display/storage: kcal to whole numbers, grams to 0.1. */
export function roundMacros(m: Macros): Macros {
  return { kcal: Math.round(m.kcal), protein: r1(m.protein), carbs: r1(m.carbs), fat: r1(m.fat), fiber: m.fiber == null ? null : r1(m.fiber) }
}

/** A food's macros for `quantity` servings (negative/NaN quantities count as 0). */
export function scaleMacros(per: Macros, quantity: number): Macros {
  const q = Number.isFinite(quantity) && quantity > 0 ? quantity : 0
  return roundMacros({
    kcal: per.kcal * q,
    protein: per.protein * q,
    carbs: per.carbs * q,
    fat: per.fat * q,
    fiber: per.fiber == null ? null : per.fiber * q,
  })
}

/** Sum of several macro sets; fiber stays null only when every part is null. */
export function sumMacros(parts: Macros[]): Macros {
  let fiberSeen = false
  const out = parts.reduce(
    (a, m) => {
      if (m.fiber != null) fiberSeen = true
      return { kcal: a.kcal + m.kcal, protein: a.protein + m.protein, carbs: a.carbs + m.carbs, fat: a.fat + m.fat, fiber: (a.fiber ?? 0) + (m.fiber ?? 0) }
    },
    { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 as number | null },
  )
  return roundMacros({ ...out, fiber: fiberSeen ? out.fiber : null })
}

/** A meal template's macros: Σ food × servings. */
export function mealMacros(items: { quantity: number; food: Macros }[]): Macros {
  return sumMacros(items.map((i) => scaleMacros(i.food, i.quantity)))
}

/** Energy implied by the macros (4/4/9 kcal per gram). */
export function kcalFromMacros(m: Pick<Macros, 'protein' | 'carbs' | 'fat'>): number {
  return Math.round(m.protein * 4 + m.carbs * 4 + m.fat * 9)
}

export interface PlanTargetsSource {
  kcal: number
  protein: number
  carbs: number
  fat: number
  waterMl: number | null
  trainingTargets: boolean
  trainingKcal: number | null
  trainingProtein: number | null
  trainingCarbs: number | null
  trainingFat: number | null
}

/** The targets for a day: training-day numbers when the plan has them and it is a training day. */
export function targetsFor(plan: PlanTargetsSource, trainingDay: boolean): Targets {
  if (plan.trainingTargets && trainingDay) {
    return {
      kcal: plan.trainingKcal ?? plan.kcal,
      protein: plan.trainingProtein ?? plan.protein,
      carbs: plan.trainingCarbs ?? plan.carbs,
      fat: plan.trainingFat ?? plan.fat,
      waterMl: plan.waterMl,
    }
  }
  return { kcal: plan.kcal, protein: plan.protein, carbs: plan.carbs, fat: plan.fat, waterMl: plan.waterMl }
}

/** 0..∞ fraction of a target reached (0 when there is no target). */
export function fraction(value: number, target: number | null | undefined): number {
  if (!target || target <= 0) return 0
  return Math.max(0, value / target)
}

/** How far energy may stray from the target and still count as "on target". */
export const KCAL_TOLERANCE = 0.1
/** Protein must reach this share of its target to count. */
export const PROTEIN_FLOOR = 0.9

/**
 * Was a logged day on target? Energy within ±10% of the target and protein at
 * least 90% of its target (a target of 0 is ignored). Days with nothing
 * logged are not on target.
 */
export function dayOnTarget(totals: Macros, t: Pick<Targets, 'kcal' | 'protein'>, logged: boolean): boolean {
  if (!logged) return false
  const kcalOk = t.kcal > 0 ? Math.abs(totals.kcal - t.kcal) <= t.kcal * KCAL_TOLERANCE : true
  const proteinOk = t.protein > 0 ? totals.protein >= t.protein * PROTEIN_FLOOR : true
  return kcalOk && proteinOk
}

export interface DaySummary {
  date: string
  logged: boolean
  totals: Macros
  targets: Targets | null
  onTarget: boolean
}

export interface AdherenceSummary {
  days: number
  loggedDays: number
  onTargetDays: number
  /** Share of the window's days on target (0..1). */
  adherence: number
  /** Averages over LOGGED days only (null when nothing was logged). */
  avg: { kcal: number; protein: number; carbs: number; fat: number } | null
}

export function summarize(days: DaySummary[]): AdherenceSummary {
  const logged = days.filter((d) => d.logged)
  const onTarget = days.filter((d) => d.onTarget).length
  const avg = logged.length
    ? {
        kcal: Math.round(logged.reduce((a, d) => a + d.totals.kcal, 0) / logged.length),
        protein: r1(logged.reduce((a, d) => a + d.totals.protein, 0) / logged.length),
        carbs: r1(logged.reduce((a, d) => a + d.totals.carbs, 0) / logged.length),
        fat: r1(logged.reduce((a, d) => a + d.totals.fat, 0) / logged.length),
      }
    : null
  return { days: days.length, loggedDays: logged.length, onTargetDays: onTarget, adherence: days.length ? onTarget / days.length : 0, avg }
}
