import { prisma } from '@/lib/prisma'
import type { VipNutritionPlan } from '@prisma/client'
import { planMeals } from './plans'

/** Foods + meal templates the plan editor can suggest (library only, published or not). */
export async function planPickOptions() {
  const [foods, meals] = await Promise.all([
    prisma.vipNutritionFood.findMany({ where: { ownerId: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, brand: true }, take: 5000 }),
    prisma.vipNutritionMeal.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true }, take: 2000 }),
  ])
  return [
    ...meals.map((m) => ({ kind: 'meal' as const, id: m.id, name: m.name })),
    ...foods.map((f) => ({ kind: 'food' as const, id: f.id, name: f.brand ? `${f.name} (${f.brand})` : f.name })),
  ]
}

export function planValues(p: VipNutritionPlan) {
  return {
    title: p.title,
    startDate: p.startDate,
    kcal: p.kcal,
    protein: p.protein,
    carbs: p.carbs,
    fat: p.fat,
    waterMl: p.waterMl,
    trainingTargets: p.trainingTargets,
    trainingKcal: p.trainingKcal,
    trainingProtein: p.trainingProtein,
    trainingCarbs: p.trainingCarbs,
    trainingFat: p.trainingFat,
    meals: planMeals(p).map((m) => ({ name: m.name, time: m.time ?? null, notes: m.notes ?? null, items: m.items })),
    coachNotes: p.coachNotes,
  }
}
