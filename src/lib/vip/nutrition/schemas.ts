import { z } from 'zod'
import { isValidDate } from '@/lib/vip/fitness/dates'

/** zod schemas shared by the member and admin nutrition APIs. */

export const id = z.string().min(1).max(64)
const grams = z.number().finite().min(0).max(2000)
export const dateStr = z.string().refine((s) => isValidDate(s), 'Must be a date (YYYY-MM-DD)')

export const foodSchema = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(160),
  brand: z.string().trim().max(120).nullish(),
  servingSize: z.number().finite().positive().max(100_000),
  servingUnit: z.string().trim().min(1).max(40),
  kcal: z.number().finite().min(0).max(20_000),
  protein: grams,
  carbs: grams,
  fat: grams,
  fiber: grams.nullish(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  published: z.boolean().optional(),
})

export const mealSchema = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(5000).nullish(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  published: z.boolean().optional(),
  sortOrder: z.number().int().min(-1000).max(1000).optional(),
  items: z.array(z.object({ foodId: id, quantity: z.number().finite().positive().max(100) })).max(50),
})

const target = z.number().int().min(0).max(20_000)
const optTarget = target.nullish()

export const planMealSchema = z.object({
  name: z.string().trim().min(1).max(80),
  time: z.string().trim().max(40).nullish(),
  notes: z.string().trim().max(1000).nullish(),
  items: z
    .array(z.object({ kind: z.enum(['food', 'meal']), id, name: z.string().trim().max(160), quantity: z.number().finite().positive().max(100) }))
    .max(30)
    .default([]),
})

export const planSchema = z.object({
  title: z.string().trim().min(1).max(160),
  startDate: dateStr.nullish(),
  kcal: target,
  protein: target,
  carbs: target,
  fat: target,
  waterMl: optTarget,
  trainingTargets: z.boolean().default(false),
  trainingKcal: optTarget,
  trainingProtein: optTarget,
  trainingCarbs: optTarget,
  trainingFat: optTarget,
  meals: z.array(planMealSchema).max(12).default([]),
  coachNotes: z.string().max(20_000).nullish(),
})

export type PlanInput = z.infer<typeof planSchema>
export type PlanMeal = z.infer<typeof planMealSchema>

export const intakeSchema = z.object({
  goals: z.string().trim().min(1).max(4000),
  preferences: z.string().trim().max(4000).nullish(),
  dislikes: z.string().trim().max(4000).nullish(),
  allergies: z.string().trim().max(4000).nullish(),
  mealsPerDay: z.number().int().min(1).max(12).nullish(),
  schedule: z.string().trim().max(4000).nullish(),
  notes: z.string().trim().max(4000).nullish(),
})

export type IntakeInput = z.infer<typeof intakeSchema>

export const INTAKE_STATUSES = ['NEW', 'IN_PROGRESS', 'DELIVERED'] as const
export type IntakeStatus = (typeof INTAKE_STATUSES)[number]
