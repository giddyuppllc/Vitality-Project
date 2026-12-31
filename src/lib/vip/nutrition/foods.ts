import type { Prisma, VipNutritionFood } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { mealMacros, roundMacros, type Macros } from './macros'
import type { CsvFood } from './csv'

/**
 * The food library (ownerId null, managed at /admin/vip/nutrition/foods),
 * members' private foods (ownerId = the member), and meal templates.
 * No third-party food database: every food is entered by the team or the member.
 */

export class NutritionError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}

export interface FoodInput {
  name: string
  brand?: string | null
  servingSize: number
  servingUnit: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber?: number | null
  tags?: string[]
  published?: boolean
}

export interface FoodView {
  id: string
  name: string
  brand: string | null
  servingSize: number
  servingUnit: string
  macros: Macros
  tags: string[]
  published: boolean
  own: boolean
}

export const foodMacros = (f: Pick<VipNutritionFood, 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber'>): Macros => ({ kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, fiber: f.fiber })

export function foodView(f: VipNutritionFood): FoodView {
  return { id: f.id, name: f.name, brand: f.brand, servingSize: f.servingSize, servingUnit: f.servingUnit, macros: roundMacros(foodMacros(f)), tags: f.tags, published: f.published, own: !!f.ownerId }
}

export const cleanTags = (tags: string[] | undefined) => [...new Set((tags ?? []).map((t) => t.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 20)

function foodData(d: FoodInput) {
  return {
    name: d.name.trim().slice(0, 160),
    brand: d.brand?.trim().slice(0, 120) || null,
    servingSize: d.servingSize > 0 ? d.servingSize : 1,
    servingUnit: d.servingUnit.trim().slice(0, 40) || 'serving',
    kcal: d.kcal,
    protein: d.protein,
    carbs: d.carbs,
    fat: d.fat,
    fiber: d.fiber ?? null,
    tags: cleanTags(d.tags),
  }
}

// ─── Library (admin) ────────────────────────────────────────────────────────

export async function listLibraryFoods(q?: string, take = 500): Promise<VipNutritionFood[]> {
  const where: Prisma.VipNutritionFoodWhereInput = { ownerId: null }
  const s = q?.trim()
  if (s) where.OR = [{ name: { contains: s, mode: 'insensitive' } }, { brand: { contains: s, mode: 'insensitive' } }, { tags: { has: s.toLowerCase() } }]
  return prisma.vipNutritionFood.findMany({ where, orderBy: [{ name: 'asc' }], take })
}

export async function saveLibraryFood(d: FoodInput & { id?: string }): Promise<VipNutritionFood> {
  const data = { ...foodData(d), published: d.published ?? true }
  if (d.id) {
    const prev = await prisma.vipNutritionFood.findUnique({ where: { id: d.id } })
    if (!prev || prev.ownerId) throw new NutritionError('Not found', 404)
    return prisma.vipNutritionFood.update({ where: { id: d.id }, data })
  }
  return prisma.vipNutritionFood.create({ data })
}

export async function deleteLibraryFood(id: string): Promise<void> {
  const prev = await prisma.vipNutritionFood.findUnique({ where: { id }, include: { _count: { select: { mealItems: true } } } })
  if (!prev || prev.ownerId) throw new NutritionError('Not found', 404)
  if (prev._count.mealItems > 0) throw new NutritionError(`It is used in ${prev._count.mealItems} meal template item(s). Remove it from those meals first, or unpublish it.`, 409)
  await prisma.vipNutritionFood.delete({ where: { id } })
}

/** CSV import: a library food with the same name + brand (case-insensitive) is updated, otherwise created. */
export async function importLibraryFoods(rows: CsvFood[]): Promise<{ created: number; updated: number }> {
  let created = 0
  let updated = 0
  for (const r of rows) {
    const existing = await prisma.vipNutritionFood.findFirst({
      where: { ownerId: null, name: { equals: r.name, mode: 'insensitive' }, brand: r.brand ? { equals: r.brand, mode: 'insensitive' } : null },
      select: { id: true },
    })
    const data = foodData(r)
    if (existing) {
      await prisma.vipNutritionFood.update({ where: { id: existing.id }, data })
      updated++
    } else {
      await prisma.vipNutritionFood.create({ data: { ...data, published: true } })
      created++
    }
  }
  return { created, updated }
}

// ─── Member foods ───────────────────────────────────────────────────────────

export const MEMBER_FOODS_MAX = 500

export async function listOwnFoods(userId: string): Promise<VipNutritionFood[]> {
  return prisma.vipNutritionFood.findMany({ where: { ownerId: userId }, orderBy: { name: 'asc' }, take: MEMBER_FOODS_MAX })
}

export async function saveOwnFood(userId: string, d: FoodInput & { id?: string }): Promise<VipNutritionFood> {
  const data = foodData(d)
  if (d.id) {
    const prev = await prisma.vipNutritionFood.findUnique({ where: { id: d.id }, select: { ownerId: true } })
    // Another member's food or a library food looks exactly like a missing one.
    if (!prev || prev.ownerId !== userId) throw new NutritionError('Not found', 404)
    return prisma.vipNutritionFood.update({ where: { id: d.id }, data })
  }
  const count = await prisma.vipNutritionFood.count({ where: { ownerId: userId } })
  if (count >= MEMBER_FOODS_MAX) throw new NutritionError(`You can keep up to ${MEMBER_FOODS_MAX} of your own foods. Delete some you no longer use.`, 409)
  return prisma.vipNutritionFood.create({ data: { ...data, ownerId: userId } })
}

export async function deleteOwnFood(userId: string, id: string): Promise<void> {
  const r = await prisma.vipNutritionFood.deleteMany({ where: { id, ownerId: userId } })
  if (r.count === 0) throw new NutritionError('Not found', 404)
}

/** A food the member may log: a published library food or one of their own. */
export async function loggableFood(userId: string, id: string): Promise<VipNutritionFood | null> {
  const f = await prisma.vipNutritionFood.findUnique({ where: { id } })
  if (!f) return null
  if (f.ownerId ? f.ownerId !== userId : !f.published) return null
  return f
}

// ─── Meal templates ─────────────────────────────────────────────────────────

export interface MealInput {
  id?: string
  name: string
  description?: string | null
  tags?: string[]
  published?: boolean
  sortOrder?: number
  items: { foodId: string; quantity: number }[]
}

export interface MealView {
  id: string
  name: string
  description: string | null
  tags: string[]
  published: boolean
  sortOrder: number
  macros: Macros
  items: { id: string; foodId: string; quantity: number; food: FoodView }[]
}

const mealInclude = { items: { orderBy: { sortOrder: 'asc' as const }, include: { food: true } } }
type MealRow = Prisma.VipNutritionMealGetPayload<{ include: typeof mealInclude }>

export function mealView(m: MealRow): MealView {
  return {
    id: m.id,
    name: m.name,
    description: m.description,
    tags: m.tags,
    published: m.published,
    sortOrder: m.sortOrder,
    macros: mealMacros(m.items.map((i) => ({ quantity: i.quantity, food: foodMacros(i.food) }))),
    items: m.items.map((i) => ({ id: i.id, foodId: i.foodId, quantity: i.quantity, food: foodView(i.food) })),
  }
}

export async function listMeals(opts: { publishedOnly?: boolean; q?: string; take?: number } = {}): Promise<MealView[]> {
  const where: Prisma.VipNutritionMealWhereInput = {}
  if (opts.publishedOnly) where.published = true
  const s = opts.q?.trim()
  if (s) where.OR = [{ name: { contains: s, mode: 'insensitive' } }, { tags: { has: s.toLowerCase() } }]
  const rows = await prisma.vipNutritionMeal.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: mealInclude, take: opts.take ?? 500 })
  return rows.map(mealView)
}

export async function getMeal(id: string): Promise<MealView | null> {
  const m = await prisma.vipNutritionMeal.findUnique({ where: { id }, include: mealInclude })
  return m ? mealView(m) : null
}

export async function saveMeal(d: MealInput): Promise<MealView> {
  const foodIds = [...new Set(d.items.map((i) => i.foodId))]
  const foods = await prisma.vipNutritionFood.findMany({ where: { id: { in: foodIds }, ownerId: null }, select: { id: true } })
  if (foods.length !== foodIds.length) throw new NutritionError('Every item must be a food from the library')
  const data = {
    name: d.name.trim().slice(0, 160),
    description: d.description?.trim() || null,
    tags: cleanTags(d.tags),
    published: d.published ?? true,
    sortOrder: d.sortOrder ?? 0,
  }
  const items = d.items.map((i, n) => ({ foodId: i.foodId, quantity: i.quantity, sortOrder: n }))
  const id = await prisma.$transaction(async (tx) => {
    if (d.id) {
      await tx.vipNutritionMeal.update({ where: { id: d.id }, data })
      await tx.vipNutritionMealItem.deleteMany({ where: { mealId: d.id } })
      if (items.length) await tx.vipNutritionMealItem.createMany({ data: items.map((i) => ({ ...i, mealId: d.id! })) })
      return d.id
    }
    const m = await tx.vipNutritionMeal.create({ data: { ...data, items: { create: items } } })
    return m.id
  })
  return (await getMeal(id))!
}

export async function deleteMeal(id: string): Promise<void> {
  await prisma.vipNutritionMeal.delete({ where: { id } })
}

// ─── Member search (library + own foods + meal templates) ──────────────────

export interface SearchResult {
  foods: FoodView[]
  meals: MealView[]
}

export async function searchForMember(userId: string, q: string, take = 25): Promise<SearchResult> {
  const s = q.trim()
  const text: Prisma.VipNutritionFoodWhereInput[] = s
    ? [{ name: { contains: s, mode: 'insensitive' } }, { brand: { contains: s, mode: 'insensitive' } }, { tags: { has: s.toLowerCase() } }]
    : []
  const foods = await prisma.vipNutritionFood.findMany({
    where: { AND: [{ OR: [{ ownerId: userId }, { ownerId: null, published: true }] }, ...(text.length ? [{ OR: text }] : [])] },
    orderBy: [{ name: 'asc' }],
    take,
  })
  const meals = await listMeals({ publishedOnly: true, q: s, take: s ? 10 : 20 })
  // The member's own foods first.
  return { foods: foods.map(foodView).sort((a, b) => Number(b.own) - Number(a.own)), meals }
}
