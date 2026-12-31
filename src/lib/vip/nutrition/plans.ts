import type { Prisma, VipNutritionPlan } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { planMealSchema, type PlanInput, type PlanMeal } from './schemas'
import { NutritionError } from './foods'
import { z } from 'zod'

/**
 * Nutrition plans. A member's plan is VERSIONED: saving a plan for a member
 * always creates a new version that becomes the active one; the previous
 * active version is marked superseded and kept as history. Plan templates
 * (kind TEMPLATE) are edited in place and cloned to members.
 */

export type PlanRow = VipNutritionPlan

export function planMeals(p: Pick<VipNutritionPlan, 'meals'>): PlanMeal[] {
  const r = z.array(planMealSchema).safeParse(p.meals)
  return r.success ? r.data : []
}

function planData(d: PlanInput) {
  return {
    title: d.title,
    startDate: d.startDate ?? null,
    kcal: d.kcal,
    protein: d.protein,
    carbs: d.carbs,
    fat: d.fat,
    waterMl: d.waterMl ?? null,
    trainingTargets: d.trainingTargets,
    trainingKcal: d.trainingTargets ? (d.trainingKcal ?? null) : null,
    trainingProtein: d.trainingTargets ? (d.trainingProtein ?? null) : null,
    trainingCarbs: d.trainingTargets ? (d.trainingCarbs ?? null) : null,
    trainingFat: d.trainingTargets ? (d.trainingFat ?? null) : null,
    meals: d.meals as unknown as Prisma.InputJsonValue,
    coachNotes: d.coachNotes?.trim() || null,
  }
}

export function planToInput(p: VipNutritionPlan): PlanInput {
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
    meals: planMeals(p),
    coachNotes: p.coachNotes,
  }
}

// ─── Member plans ───────────────────────────────────────────────────────────

export async function activePlan(userId: string): Promise<VipNutritionPlan | null> {
  return prisma.vipNutritionPlan.findFirst({ where: { kind: 'MEMBER', userId, active: true }, orderBy: { version: 'desc' } })
}

export async function planHistory(userId: string): Promise<VipNutritionPlan[]> {
  return prisma.vipNutritionPlan.findMany({ where: { kind: 'MEMBER', userId }, orderBy: { version: 'desc' }, take: 100 })
}

/** Save a new version for a member; it supersedes the active one. */
export async function createPlanVersion(userId: string, d: PlanInput, adminId: string | null, templateId: string | null = null): Promise<VipNutritionPlan> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) throw new NutritionError('Member not found', 404)
  return prisma.$transaction(async (tx) => {
    const last = await tx.vipNutritionPlan.findFirst({ where: { kind: 'MEMBER', userId }, orderBy: { version: 'desc' }, select: { version: true } })
    await tx.vipNutritionPlan.updateMany({ where: { kind: 'MEMBER', userId, active: true }, data: { active: false, supersededAt: new Date() } })
    return tx.vipNutritionPlan.create({
      data: { ...planData(d), kind: 'MEMBER', userId, version: (last?.version ?? 0) + 1, active: true, templateId, createdById: adminId },
    })
  })
}

/** Switch a member's plan off (kept in history; no new version). */
export async function deactivatePlans(userId: string): Promise<number> {
  const r = await prisma.vipNutritionPlan.updateMany({ where: { kind: 'MEMBER', userId, active: true }, data: { active: false, supersededAt: new Date() } })
  return r.count
}

/** Make an older version the active one again (as a NEW version, so history stays linear). */
export async function restorePlanVersion(planId: string, adminId: string | null): Promise<VipNutritionPlan> {
  const p = await prisma.vipNutritionPlan.findUnique({ where: { id: planId } })
  if (!p || p.kind !== 'MEMBER' || !p.userId) throw new NutritionError('Not found', 404)
  return createPlanVersion(p.userId, planToInput(p), adminId, p.templateId)
}

/** The plan in effect on `date`: the highest version that had started by then. */
export function planOn<T extends Pick<VipNutritionPlan, 'version' | 'startDate' | 'createdAt' | 'supersededAt' | 'active'>>(plans: T[], date: string): T | null {
  const sorted = [...plans].sort((a, b) => b.version - a.version)
  for (const p of sorted) {
    const start = p.startDate ?? p.createdAt.toISOString().slice(0, 10)
    if (start > date) continue
    // A plan switched off (not superseded by a newer version) stops applying.
    if (!p.active && p === sorted[0] && p.supersededAt && p.supersededAt.toISOString().slice(0, 10) <= date) return null
    return p
  }
  return null
}

// ─── Templates ──────────────────────────────────────────────────────────────

export async function listTemplates(): Promise<VipNutritionPlan[]> {
  return prisma.vipNutritionPlan.findMany({ where: { kind: 'TEMPLATE' }, orderBy: { title: 'asc' }, take: 500 })
}

export async function saveTemplate(d: PlanInput & { id?: string }, adminId: string | null): Promise<VipNutritionPlan> {
  const data = { ...planData(d), startDate: null }
  if (d.id) {
    const prev = await prisma.vipNutritionPlan.findUnique({ where: { id: d.id }, select: { kind: true } })
    if (!prev || prev.kind !== 'TEMPLATE') throw new NutritionError('Not found', 404)
    return prisma.vipNutritionPlan.update({ where: { id: d.id }, data })
  }
  return prisma.vipNutritionPlan.create({ data: { ...data, kind: 'TEMPLATE', createdById: adminId } })
}

export async function deleteTemplate(id: string): Promise<void> {
  const r = await prisma.vipNutritionPlan.deleteMany({ where: { id, kind: 'TEMPLATE' } })
  if (r.count === 0) throw new NutritionError('Not found', 404)
}

export async function cloneTemplateToMember(templateId: string, userId: string, adminId: string | null, startDate?: string | null): Promise<VipNutritionPlan> {
  const t = await prisma.vipNutritionPlan.findUnique({ where: { id: templateId } })
  if (!t || t.kind !== 'TEMPLATE') throw new NutritionError('Template not found', 404)
  return createPlanVersion(userId, { ...planToInput(t), startDate: startDate ?? null }, adminId, t.id)
}
