import type { VipNutritionDay, VipNutritionEntry, VipNutritionPlan } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { addDays, isValidDate } from '@/lib/vip/fitness/dates'
import { NutritionError, foodMacros, getMeal, loggableFood } from './foods'
import { dayOnTarget, roundMacros, scaleMacros, sumMacros, summarize, targetsFor, type AdherenceSummary, type DaySummary, type Macros, type Targets } from './macros'
import { planHistory, planOn } from './plans'

/**
 * The member's daily food log. Every query is scoped to the signed-in
 * member's own userId; an entry id belonging to someone else behaves exactly
 * like a missing one (404).
 */

export const ENTRIES_PER_DAY_MAX = 200
/** How far back a member may edit their log. */
export const EDIT_WINDOW_DAYS = 90

export function assertEditableDate(date: string, today: string): void {
  if (!isValidDate(date)) throw new NutritionError('Invalid date')
  // One day ahead allowed: a member just past midnight in another zone.
  if (date > addDays(today, 1)) throw new NutritionError('That day has not happened yet')
  if (date < addDays(today, -EDIT_WINDOW_DAYS)) throw new NutritionError(`Entries older than ${EDIT_WINDOW_DAYS} days can’t be changed`)
}

export const entryMacros = (e: Pick<VipNutritionEntry, 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber'>): Macros => ({ kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat, fiber: e.fiber })

export type AddEntryInput =
  | { kind: 'food'; foodId: string; quantity: number; slot: string }
  | { kind: 'meal'; mealId: string; quantity: number; slot: string }
  | { kind: 'quick'; name?: string | null; kcal: number; protein?: number | null; carbs?: number | null; fat?: number | null; slot: string }

async function guardCount(userId: string, date: string, adding = 1) {
  const n = await prisma.vipNutritionEntry.count({ where: { userId, date } })
  if (n + adding > ENTRIES_PER_DAY_MAX) throw new NutritionError(`A day holds up to ${ENTRIES_PER_DAY_MAX} entries`, 409)
}

const cleanSlot = (s: string) => s.trim().slice(0, 80) || 'Meal'

export async function addEntry(userId: string, date: string, d: AddEntryInput): Promise<VipNutritionEntry> {
  await guardCount(userId, date)
  const slot = cleanSlot(d.slot)
  if (d.kind === 'food') {
    const f = await loggableFood(userId, d.foodId)
    if (!f) throw new NutritionError('Food not found', 404)
    const m = scaleMacros(foodMacros(f), d.quantity)
    return prisma.vipNutritionEntry.create({
      data: { userId, date, slot, source: 'FOOD', foodId: f.id, name: f.brand ? `${f.name} (${f.brand})` : f.name, quantity: d.quantity, unitLabel: `${f.servingSize} ${f.servingUnit}`.slice(0, 60), ...m },
    })
  }
  if (d.kind === 'meal') {
    const meal = await getMeal(d.mealId)
    if (!meal || !meal.published) throw new NutritionError('Meal not found', 404)
    const m = scaleMacros(meal.macros, d.quantity)
    return prisma.vipNutritionEntry.create({ data: { userId, date, slot, source: 'MEAL', mealTemplateId: meal.id, name: meal.name, quantity: d.quantity, unitLabel: 'serving', ...m } })
  }
  const m = roundMacros({ kcal: d.kcal, protein: d.protein ?? 0, carbs: d.carbs ?? 0, fat: d.fat ?? 0, fiber: null })
  return prisma.vipNutritionEntry.create({ data: { userId, date, slot, source: 'QUICK', name: d.name?.trim().slice(0, 160) || 'Quick add', quantity: 1, ...m } })
}

async function ownEntry(userId: string, id: string): Promise<VipNutritionEntry> {
  const e = await prisma.vipNutritionEntry.findUnique({ where: { id } })
  if (!e || e.userId !== userId) throw new NutritionError('Not found', 404)
  return e
}

/** Change servings (macros rescale from the snapshot) and/or move it to another meal slot. */
export async function updateEntry(userId: string, id: string, d: { quantity?: number; slot?: string }, today: string): Promise<VipNutritionEntry> {
  const e = await ownEntry(userId, id)
  assertEditableDate(e.date, today)
  const data: Partial<VipNutritionEntry> = {}
  if (d.slot !== undefined) data.slot = cleanSlot(d.slot)
  if (d.quantity !== undefined && e.source !== 'QUICK' && e.quantity > 0) {
    Object.assign(data, scaleMacros(entryMacros(e), d.quantity / e.quantity), { quantity: d.quantity })
  }
  return prisma.vipNutritionEntry.update({ where: { id }, data })
}

export async function deleteEntry(userId: string, id: string, today: string): Promise<void> {
  const e = await ownEntry(userId, id)
  assertEditableDate(e.date, today)
  await prisma.vipNutritionEntry.delete({ where: { id } })
}

/** Copy every entry from one day onto another (appended). Returns how many were copied. */
export async function copyDay(userId: string, from: string, to: string): Promise<number> {
  const src = await prisma.vipNutritionEntry.findMany({ where: { userId, date: from }, orderBy: { createdAt: 'asc' } })
  if (!src.length) return 0
  await guardCount(userId, to, src.length)
  await prisma.vipNutritionEntry.createMany({
    data: src.map((e) => ({
      userId,
      date: to,
      slot: e.slot,
      source: e.source,
      foodId: e.foodId,
      mealTemplateId: e.mealTemplateId,
      name: e.name,
      quantity: e.quantity,
      unitLabel: e.unitLabel,
      kcal: e.kcal,
      protein: e.protein,
      carbs: e.carbs,
      fat: e.fat,
      fiber: e.fiber,
    })),
  })
  return src.length
}

export async function saveDay(userId: string, date: string, d: { waterMl?: number | null; notes?: string | null; trainingDay?: boolean | null }): Promise<VipNutritionDay> {
  const data: Partial<VipNutritionDay> = {}
  if (d.waterMl !== undefined) data.waterMl = d.waterMl == null ? null : Math.round(d.waterMl)
  if (d.notes !== undefined) data.notes = d.notes?.trim().slice(0, 2000) || null
  if (d.trainingDay !== undefined) data.trainingDay = d.trainingDay
  return prisma.vipNutritionDay.upsert({ where: { userId_date: { userId, date } }, create: { userId, date, ...data }, update: data })
}

// ─── Reading a day / a window ───────────────────────────────────────────────

async function workoutDates(userId: string, from: string, to: string): Promise<Set<string>> {
  const rows = await prisma.vipWorkoutLog.findMany({ where: { userId, localDate: { gte: from, lte: to }, finishedAt: { not: null } }, select: { localDate: true } })
  return new Set(rows.map((r) => r.localDate).filter((d): d is string => !!d))
}

export interface DayLog {
  date: string
  entries: VipNutritionEntry[]
  day: VipNutritionDay | null
  totals: Macros
  /** The member said so, or (unset) a finished workout that day. */
  trainingDay: boolean
  trainingDayAuto: boolean
  plan: VipNutritionPlan | null
  targets: Targets | null
}

export async function dayLog(userId: string, date: string): Promise<DayLog> {
  const [entries, day, plans, worked] = await Promise.all([
    prisma.vipNutritionEntry.findMany({ where: { userId, date }, orderBy: { createdAt: 'asc' } }),
    prisma.vipNutritionDay.findUnique({ where: { userId_date: { userId, date } } }),
    planHistory(userId),
    workoutDates(userId, date, date),
  ])
  const auto = worked.has(date)
  const trainingDay = day?.trainingDay ?? auto
  const plan = planOn(plans, date)
  return {
    date,
    entries,
    day,
    totals: sumMacros(entries.map(entryMacros)),
    trainingDay,
    trainingDayAuto: day?.trainingDay == null,
    plan,
    targets: plan ? targetsFor(plan, trainingDay) : null,
  }
}

export interface WindowDay extends DaySummary {
  waterMl: number | null
}

/** The `n` days ending on `end` (oldest first), each with totals vs that day's plan. */
export async function adherenceWindow(userId: string, end: string, n: number): Promise<{ days: WindowDay[]; summary: AdherenceSummary }> {
  const start = addDays(end, -(n - 1))
  const [entries, dayRows, plans, worked] = await Promise.all([
    prisma.vipNutritionEntry.findMany({ where: { userId, date: { gte: start, lte: end } }, select: { date: true, kcal: true, protein: true, carbs: true, fat: true, fiber: true } }),
    prisma.vipNutritionDay.findMany({ where: { userId, date: { gte: start, lte: end } } }),
    planHistory(userId),
    workoutDates(userId, start, end),
  ])
  const byDate = new Map<string, Macros[]>()
  for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) ?? []), entryMacros(e)])
  const dayMap = new Map(dayRows.map((d) => [d.date, d]))
  const days: WindowDay[] = []
  for (let i = 0; i < n; i++) {
    const date = addDays(start, i)
    const parts = byDate.get(date) ?? []
    const totals = sumMacros(parts)
    const plan = planOn(plans, date)
    const training = dayMap.get(date)?.trainingDay ?? worked.has(date)
    const targets = plan ? targetsFor(plan, training) : null
    const logged = parts.length > 0
    days.push({ date, logged, totals, targets, onTarget: targets ? dayOnTarget(totals, targets, logged) : false, waterMl: dayMap.get(date)?.waterMl ?? null })
  }
  return { days, summary: summarize(days) }
}
