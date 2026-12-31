import { beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { makeUser, params, req, setSession } from '../helpers'
import * as dayApi from '@/app/api/vip/nutrition/day/route'
import * as entriesApi from '@/app/api/vip/nutrition/entries/route'
import * as entryApi from '@/app/api/vip/nutrition/entries/[id]/route'
import * as copyApi from '@/app/api/vip/nutrition/copy/route'
import * as foodsApi from '@/app/api/vip/nutrition/foods/route'
import * as foodApi from '@/app/api/vip/nutrition/foods/[id]/route'
import * as intakeApi from '@/app/api/vip/nutrition/intake/route'
import * as adminFoods from '@/app/api/admin/vip/nutrition/foods/route'
import * as adminMeals from '@/app/api/admin/vip/nutrition/meals/route'
import * as adminPlans from '@/app/api/admin/vip/nutrition/plans/route'
import * as adminIntakes from '@/app/api/admin/vip/nutrition/intakes/route'
import * as adminSettings from '@/app/api/admin/vip/nutrition/settings/route'
import { dayOnTarget, kcalFromMacros, mealMacros, scaleMacros, sumMacros, summarize, targetsFor } from '@/lib/vip/nutrition/macros'
import { foodsToCsv, parseCsv, parseFoodCsv } from '@/lib/vip/nutrition/csv'
import { NUTRITION_TIERS_KEY, nutritionOpen, parseNutritionTiers } from '@/lib/vip/nutrition/access'
import { activePlan, planHistory, planOn } from '@/lib/vip/nutrition/plans'
import { adherenceWindow } from '@/lib/vip/nutrition/log'
import { localDate, addDays } from '@/lib/vip/fitness/dates'

type H = (r: NextRequest, c: { params: Promise<Record<string, unknown>> }) => Promise<Response>
const call = async (fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) => {
  const res = await (fn as H)(r, params(p))
  const text = await res.text()
  let body: Record<string, any> | null = null
  try {
    body = JSON.parse(text)
  } catch {
    body = { text }
  }
  return { status: res.status, body: body as Record<string, any>, headers: res.headers }
}

let admin: Awaited<ReturnType<typeof makeUser>>
let elite: Awaited<ReturnType<typeof makeUser>>
let elite2: Awaited<ReturnType<typeof makeUser>>
let plus: Awaited<ReturnType<typeof makeUser>>
let outsider: Awaited<ReturnType<typeof makeUser>>
const today = () => localDate(new Date(), 'America/New_York')
const ids = {} as Record<string, string>

const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
const adminPost = async (fn: unknown, url: string, body: Record<string, unknown>, expected = 200) => {
  asAdmin()
  const r = await call(fn, req(url, { body }))
  expect(r.status, JSON.stringify(r.body)).toBe(expected)
  return r.body
}
const plan = (over: Record<string, unknown> = {}) => ({ title: 'ZZ Cut', kcal: 2000, protein: 150, carbs: 200, fat: 60, waterMl: 3000, trainingTargets: true, trainingKcal: 2400, trainingCarbs: 280, meals: [{ name: 'Breakfast', items: [] }], ...over })

beforeAll(async () => {
  admin = await makeUser({ tag: 'nut-admin', role: 'ADMIN' })
  elite = await makeUser({ tag: 'nut-elite', tier: 'PREMIUM' })
  elite2 = await makeUser({ tag: 'nut-elite2', tier: 'PREMIUM' })
  plus = await makeUser({ tag: 'nut-plus', tier: 'PLUS' })
  outsider = await makeUser({ tag: 'nut-outsider' })
  await prisma.siteSetting.deleteMany({ where: { key: NUTRITION_TIERS_KEY } })
  const stamp = Date.now().toString(36)
  ids.oats = (await adminPost(adminFoods.POST, '/api/admin/vip/nutrition/foods', { op: 'food.upsert', name: `ZZ Oats ${stamp}`, servingSize: 40, servingUnit: 'g', kcal: 150, protein: 5, carbs: 27, fat: 3, fiber: 4, tags: ['Breakfast'] })).id
  ids.whey = (await adminPost(adminFoods.POST, '/api/admin/vip/nutrition/foods', { op: 'food.upsert', name: `ZZ Whey ${stamp}`, brand: 'ZZ Brand', servingSize: 30, servingUnit: 'g', kcal: 120, protein: 24, carbs: 3, fat: 1.5 })).id
  ids.hidden = (await adminPost(adminFoods.POST, '/api/admin/vip/nutrition/foods', { op: 'food.upsert', name: `ZZ Hidden ${stamp}`, servingSize: 1, servingUnit: 'serving', kcal: 10, protein: 0, carbs: 0, fat: 0, published: false })).id
  ids.meal = (await adminPost(adminMeals.POST, '/api/admin/vip/nutrition/meals', { op: 'meal.upsert', name: `ZZ Protein oats ${stamp}`, tags: ['breakfast', 'high-protein'], items: [{ foodId: ids.oats, quantity: 2 }, { foodId: ids.whey, quantity: 1 }] })).id
})

describe('macro math', () => {
  it('scales, sums and computes meal templates', () => {
    const oats = { kcal: 150, protein: 5, carbs: 27, fat: 3, fiber: 4 }
    const whey = { kcal: 120, protein: 24, carbs: 3, fat: 1.5, fiber: null }
    expect(scaleMacros(oats, 1.5)).toEqual({ kcal: 225, protein: 7.5, carbs: 40.5, fat: 4.5, fiber: 6 })
    expect(scaleMacros(oats, -2)).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 })
    expect(mealMacros([{ quantity: 2, food: oats }, { quantity: 1, food: whey }])).toEqual({ kcal: 420, protein: 34, carbs: 57, fat: 7.5, fiber: 8 })
    expect(sumMacros([whey, whey]).fiber).toBeNull()
    expect(sumMacros([]).kcal).toBe(0)
    expect(kcalFromMacros({ protein: 10, carbs: 10, fat: 10 })).toBe(170)
  })

  it('training-day targets, on-target rule and averages', () => {
    const p = { kcal: 2000, protein: 150, carbs: 200, fat: 60, waterMl: null, trainingTargets: true, trainingKcal: 2400, trainingProtein: null, trainingCarbs: 280, trainingFat: null }
    expect(targetsFor(p, true)).toMatchObject({ kcal: 2400, protein: 150, carbs: 280, fat: 60 })
    expect(targetsFor(p, false)).toMatchObject({ kcal: 2000, carbs: 200 })
    expect(targetsFor({ ...p, trainingTargets: false }, true).kcal).toBe(2000)
    const t = { kcal: 2000, protein: 150 }
    const m = (kcal: number, protein: number) => ({ kcal, protein, carbs: 0, fat: 0, fiber: null })
    expect(dayOnTarget(m(2150, 140), t, true)).toBe(true)
    expect(dayOnTarget(m(2250, 160), t, true)).toBe(false)
    expect(dayOnTarget(m(2000, 120), t, true)).toBe(false)
    expect(dayOnTarget(m(2000, 150), t, false)).toBe(false)
    const s = summarize([
      { date: 'a', logged: true, totals: m(2000, 150), targets: null, onTarget: true },
      { date: 'b', logged: true, totals: m(1000, 50), targets: null, onTarget: false },
      { date: 'c', logged: false, totals: m(0, 0), targets: null, onTarget: false },
    ])
    expect(s).toMatchObject({ days: 3, loggedDays: 2, onTargetDays: 1, avg: { kcal: 1500, protein: 100 } })
    expect(s.adherence).toBeCloseTo(1 / 3)
  })

  it('CSV round-trips and reports bad rows', () => {
    expect(parseCsv('a,"b ""q"", c",d\r\n1,2,3\n')).toEqual([['a', 'b "q", c', 'd'], ['1', '2', '3']])
    const csv = foodsToCsv([{ name: 'Rice, white', brand: null, servingSize: 100, servingUnit: 'g', kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: null, tags: ['carb', 'grain'] }])
    const back = parseFoodCsv(csv)
    expect(back.errors).toEqual([])
    expect(back.foods[0]).toMatchObject({ name: 'Rice, white', servingSize: 100, kcal: 130, tags: ['carb', 'grain'] })
    const bad = parseFoodCsv('Name,KCAL,protein\n,100,1\nEgg,abc,6\nEgg,70,6\n')
    expect(bad.foods).toHaveLength(1)
    expect(bad.errors.map((e) => e.line)).toEqual([2, 3])
    expect(foodsToCsv([{ name: '=HYPERLINK()', brand: null, servingSize: 1, servingUnit: 'g', kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: null, tags: [] }])).toContain("'=HYPERLINK()")
  })
})

describe('eligibility', () => {
  it('defaults to Vital Elite only; admin can change it', async () => {
    expect(parseNutritionTiers(undefined)).toEqual(['PREMIUM'])
    expect(parseNutritionTiers('')).toEqual([])
    expect(parseNutritionTiers('plus, PREMIUM,bogus')).toEqual(['PLUS', 'PREMIUM'])
    expect(nutritionOpen(['PREMIUM'], 'PLUS')).toBe(false)
    expect(nutritionOpen([], 'NONE', true)).toBe(true)

    for (const [who, status] of [[null, 401], [outsider, 403], [plus, 403], [elite, 200]] as const) {
      setSession(who)
      const r = await call(dayApi.GET, req('/api/vip/nutrition/day'))
      expect(r.status, who?.email ?? 'anon').toBe(status)
      if (who === plus) expect(r.body.error).toBe('nutrition_not_included')
    }

    // Members can't change the setting.
    setSession(elite)
    expect((await call(adminSettings.PUT, req('/api/admin/vip/nutrition/settings', { method: 'PUT', body: { tiers: ['PLUS'] } }))).status).toBe(401)

    asAdmin()
    const r = await call(adminSettings.PUT, req('/api/admin/vip/nutrition/settings', { method: 'PUT', body: { tiers: ['PLUS', 'PREMIUM'] } }))
    expect(r.body.tiers).toEqual(['PLUS', 'PREMIUM'])
    setSession(plus)
    expect((await call(dayApi.GET, req('/api/vip/nutrition/day'))).status).toBe(200)
    asAdmin()
    await call(adminSettings.PUT, req('/api/admin/vip/nutrition/settings', { method: 'PUT', body: { tiers: ['PREMIUM'] } }))
    setSession(plus)
    expect((await call(dayApi.GET, req('/api/vip/nutrition/day'))).status).toBe(403)
    expect(await prisma.auditLog.count({ where: { action: 'vip.nutrition.settings', userId: admin.id } })).toBe(2)
  })
})

describe('admin auth', () => {
  it('every admin nutrition API refuses anonymous callers and members', async () => {
    const probes: [unknown, string, string, Record<string, unknown>?][] = [
      [adminFoods.GET, '/api/admin/vip/nutrition/foods?format=csv', 'GET'],
      [adminFoods.POST, '/api/admin/vip/nutrition/foods', 'POST', { op: 'food.delete', id: ids.oats }],
      [adminMeals.POST, '/api/admin/vip/nutrition/meals', 'POST', { op: 'meal.delete', id: ids.meal }],
      [adminPlans.POST, '/api/admin/vip/nutrition/plans', 'POST', { op: 'plan.create', userId: elite.id, plan: plan() }],
      [adminIntakes.POST, '/api/admin/vip/nutrition/intakes', 'POST', { op: 'intake.update', id: 'x', status: 'DELIVERED' }],
      [adminSettings.GET, '/api/admin/vip/nutrition/settings', 'GET'],
    ]
    for (const who of [null, elite]) {
      setSession(who)
      for (const [fn, url, method, body] of probes) expect((await call(fn, req(url, { method, body }))).status, url).toBe(401)
    }
    expect(await prisma.vipNutritionFood.count({ where: { id: ids.oats } })).toBe(1)
  })

  it('food library CSV export + import, audit-logged', async () => {
    asAdmin()
    const exp = await call(adminFoods.GET, req('/api/admin/vip/nutrition/foods?format=csv'))
    expect(exp.headers.get('content-type')).toContain('text/csv')
    expect(exp.body.text).toContain('ZZ Whey')
    const stamp = Date.now().toString(36)
    const r = await adminPost(adminFoods.POST, '/api/admin/vip/nutrition/foods', { op: 'food.import', csv: `name,brand,servingSize,servingUnit,kcal,protein,carbs,fat\nZZ Egg ${stamp},,1,large,70,6,0.5,5\nZZ Egg ${stamp},,1,large,72,6.3,0.4,5\nbroken,,1,g,x,1,1,1\n` })
    expect(r).toMatchObject({ created: 1, updated: 1 })
    expect(r.errors).toHaveLength(1)
    const egg = await prisma.vipNutritionFood.findFirst({ where: { name: `ZZ Egg ${stamp}` } })
    expect(egg?.kcal).toBe(72)
    expect(await prisma.auditLog.count({ where: { action: 'vip.nutrition.food.import' } })).toBeGreaterThan(0)
    // A food in a meal template can't be deleted out from under it.
    expect((await adminPost(adminFoods.POST, '/api/admin/vip/nutrition/foods', { op: 'food.delete', id: ids.oats }, 409)).error).toMatch(/meal template/)
  })
})

describe('plan versioning', () => {
  it('a new plan supersedes the old one; history is kept; templates clone', async () => {
    const v1 = (await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'plan.create', userId: elite.id, plan: plan() })).id
    const v2 = (await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'plan.create', userId: elite.id, plan: plan({ title: 'ZZ Cut v2', kcal: 1900 }) })).id
    let hist = await planHistory(elite.id)
    expect(hist.map((p) => [p.version, p.active])).toEqual([[2, true], [1, false]])
    expect(hist[1].supersededAt).not.toBeNull()
    expect((await activePlan(elite.id))?.id).toBe(v2)

    const tpl = (await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'template.upsert', plan: plan({ title: 'ZZ Template', kcal: 2500 }) })).id
    await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'plan.clone', userId: elite.id, templateId: tpl, startDate: today() })
    hist = await planHistory(elite.id)
    expect(hist[0]).toMatchObject({ version: 3, active: true, kcal: 2500, templateId: tpl, kind: 'MEMBER' })
    expect(hist.filter((p) => p.active)).toHaveLength(1)

    // Restoring v1 makes a v4 copy of it; v1 stays as it was.
    await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'plan.restore', planId: v1 })
    hist = await planHistory(elite.id)
    expect(hist[0]).toMatchObject({ version: 4, active: true, kcal: 2000 })
    expect(hist.find((p) => p.id === v1)?.active).toBe(false)

    // planOn picks the plan in effect on a date.
    const mk = (version: number, startDate: string | null, active = false) => ({ version, startDate, createdAt: new Date('2026-01-01T12:00:00Z'), supersededAt: null, active })
    const plans = [mk(1, '2026-02-01'), mk(2, '2026-03-01', true)]
    expect(planOn(plans, '2026-01-15')).toBeNull()
    expect(planOn(plans, '2026-02-10')?.version).toBe(1)
    expect(planOn(plans, '2026-03-10')?.version).toBe(2)

    expect(await prisma.auditLog.count({ where: { action: 'vip.nutrition.plan.create', entityId: v2 } })).toBe(1)
    // Template edits never touch members' versions.
    await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'template.upsert', id: tpl, plan: plan({ title: 'ZZ Template', kcal: 1 }) })
    expect((await planHistory(elite.id)).find((p) => p.version === 3)?.kcal).toBe(2500)
    await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'plan.deactivate', userId: elite.id })
    expect(await activePlan(elite.id)).toBeNull()
    await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'plan.create', userId: elite.id, plan: plan({ startDate: addDays(today(), -10) }) })
  })
})

describe('member tracking', () => {
  it('logs foods, meals and quick-adds; totals vs targets; copy yesterday', async () => {
    setSession(elite)
    const d = today()
    const add = (body: Record<string, unknown>) => call(entriesApi.POST, req('/api/vip/nutrition/entries', { body: { date: d, slot: 'Breakfast', ...body } }))
    expect((await add({ kind: 'food', foodId: ids.oats, quantity: 2 })).status).toBe(200)
    expect((await add({ kind: 'meal', mealId: ids.meal, quantity: 1 })).status).toBe(200)
    expect((await add({ kind: 'quick', name: 'Snack', kcal: 100, protein: 10 })).status).toBe(200)
    // Unpublished library foods can't be logged.
    expect((await add({ kind: 'food', foodId: ids.hidden, quantity: 1 })).status).toBe(404)
    // Future days are refused.
    expect((await call(entriesApi.POST, req('/api/vip/nutrition/entries', { body: { date: addDays(d, 5), kind: 'quick', kcal: 1 } }))).status).toBe(400)

    const day = await call(dayApi.GET, req(`/api/vip/nutrition/day?date=${d}`))
    expect(day.body.entries).toHaveLength(3)
    expect(day.body.totals).toMatchObject({ kcal: 300 + 420 + 100, protein: 10 + 34 + 10 })
    expect(day.body.targets).toMatchObject({ kcal: 2000, protein: 150 })

    // Mark it a training day → training targets.
    await call(dayApi.PUT, req('/api/vip/nutrition/day', { method: 'PUT', body: { date: d, trainingDay: true, waterMl: 1500, notes: 'ZZ note' } }))
    const t = await call(dayApi.GET, req(`/api/vip/nutrition/day?date=${d}`))
    expect(t.body.targets).toMatchObject({ kcal: 2400, carbs: 280 })
    expect(t.body.day).toMatchObject({ waterMl: 1500, notes: 'ZZ note' })

    // Servings change rescales the snapshot.
    const oatsEntry = t.body.entries.find((e: { source: string }) => e.source === 'FOOD')
    const up = await call(entryApi.PATCH, req(`/api/vip/nutrition/entries/${oatsEntry.id}`, { method: 'PATCH', body: { quantity: 1 } }), { id: oatsEntry.id })
    expect(up.body.entry).toMatchObject({ kcal: 150, quantity: 1 })

    // Copy today onto tomorrow (allowed: one day ahead) and yesterday's onto today.
    const c = await call(copyApi.POST, req('/api/vip/nutrition/copy', { body: { to: addDays(d, 1), from: d } }))
    expect(c.body.copied).toBe(3)
    const y = await call(copyApi.POST, req('/api/vip/nutrition/copy', { body: { to: d } }))
    expect(y.body.copied).toBe(0)

    const w = await adherenceWindow(elite.id, d, 7)
    expect(w.days).toHaveLength(7)
    expect(w.days[6]).toMatchObject({ date: d, logged: true })
    expect(w.summary.loggedDays).toBe(1)
  })

  it('a member cannot read or change another member’s log or foods', async () => {
    setSession(elite2)
    const d = today()
    const mine = await call(dayApi.GET, req(`/api/vip/nutrition/day?date=${d}`))
    expect(mine.body.entries).toEqual([])
    const other = await prisma.vipNutritionEntry.findFirstOrThrow({ where: { userId: elite.id } })
    expect((await call(entryApi.PATCH, req(`/api/vip/nutrition/entries/${other.id}`, { method: 'PATCH', body: { quantity: 9 } }), { id: other.id })).status).toBe(404)
    expect((await call(entryApi.DELETE, req(`/api/vip/nutrition/entries/${other.id}`, { method: 'DELETE' }), { id: other.id })).status).toBe(404)
    expect((await prisma.vipNutritionEntry.findUnique({ where: { id: other.id } }))?.quantity).toBe(other.quantity)

    // Private foods: elite's food is invisible and unloggable for elite2.
    setSession(elite)
    const own = await call(foodsApi.POST, req('/api/vip/nutrition/foods', { body: { name: 'ZZ Grandma soup', servingSize: 1, servingUnit: 'bowl', kcal: 300, protein: 20, carbs: 30, fat: 10 } }))
    expect(own.status).toBe(200)
    const fid = own.body.food.id
    const s1 = await call(foodsApi.GET, req('/api/vip/nutrition/foods?q=grandma'))
    expect(s1.body.foods.map((f: { id: string }) => f.id)).toContain(fid)
    setSession(elite2)
    const s2 = await call(foodsApi.GET, req('/api/vip/nutrition/foods?q=grandma'))
    expect(s2.body.foods.map((f: { id: string }) => f.id)).not.toContain(fid)
    expect((await call(entriesApi.POST, req('/api/vip/nutrition/entries', { body: { date: d, kind: 'food', foodId: fid, quantity: 1 } }))).status).toBe(404)
    expect((await call(foodApi.PATCH, req(`/api/vip/nutrition/foods/${fid}`, { method: 'PATCH', body: { name: 'x', servingSize: 1, servingUnit: 'g', kcal: 1, protein: 0, carbs: 0, fat: 0 } }), { id: fid })).status).toBe(404)
    expect((await call(foodApi.DELETE, req(`/api/vip/nutrition/foods/${fid}`, { method: 'DELETE' }), { id: fid })).status).toBe(404)
    // A member can't edit a library food through their own-food route either.
    expect((await call(foodApi.DELETE, req(`/api/vip/nutrition/foods/${ids.whey}`, { method: 'DELETE' }), { id: ids.whey })).status).toBe(404)
  })
})

describe('intake queue', () => {
  it('member sends an intake → NEW → delivered; member is told; private notes stay private', async () => {
    setSession(elite2)
    const r = await call(intakeApi.POST, req('/api/vip/nutrition/intake', { body: { goals: 'ZZ more energy', allergies: 'ZZ peanuts', mealsPerDay: 4 } }))
    expect(r.body).toMatchObject({ created: true, status: 'NEW' })
    const again = await call(intakeApi.POST, req('/api/vip/nutrition/intake', { body: { goals: 'ZZ more energy, edited' } }))
    expect(again.body).toMatchObject({ created: false, id: r.body.id })
    expect(await prisma.vipNotification.count({ where: { userId: admin.id, type: 'admin.nutrition_intake' } })).toBe(1)

    await adminPost(adminIntakes.POST, '/api/admin/vip/nutrition/intakes', { op: 'intake.update', id: r.body.id, status: 'IN_PROGRESS', adminNotes: 'ZZ coach-only' })
    await adminPost(adminPlans.POST, '/api/admin/vip/nutrition/plans', { op: 'plan.create', userId: elite2.id, plan: plan() })
    await adminPost(adminIntakes.POST, '/api/admin/vip/nutrition/intakes', { op: 'intake.update', id: r.body.id, status: 'DELIVERED' })
    const row = await prisma.vipNutritionIntake.findUniqueOrThrow({ where: { id: r.body.id } })
    expect(row.status).toBe('DELIVERED')
    expect(row.planId).toBe((await activePlan(elite2.id))?.id)
    expect(await prisma.vipNotification.count({ where: { userId: elite2.id, type: 'nutrition.plan_ready' } })).toBe(1)

    setSession(elite2)
    const mine = await call(intakeApi.GET, req('/api/vip/nutrition/intake'))
    expect(mine.body.intake.status).toBe('DELIVERED')
    expect(mine.body.intake.adminNotes).toBeUndefined()
    // After delivery a new submission opens a fresh intake.
    expect((await call(intakeApi.POST, req('/api/vip/nutrition/intake', { body: { goals: 'ZZ round two' } }))).body.created).toBe(true)
  })
})

describe('pages', () => {
  it('member pages render for an eligible member and show the upgrade card otherwise; coach view renders', async () => {
    const { default: Today } = await import('@/app/vip/(club)/nutrition/page')
    const { default: Plan } = await import('@/app/vip/(club)/nutrition/plan/page')
    const { default: Intake } = await import('@/app/vip/(club)/nutrition/intake/page')
    const { default: Foods } = await import('@/app/vip/(club)/nutrition/foods/page')
    const { default: Coach } = await import('@/app/admin/vip/nutrition/members/[id]/page')
    // Names of every component in the returned element tree.
    const json = (x: unknown) => {
      const names: string[] = []
      const seen = new Set<unknown>()
      const walk = (n: unknown) => {
        if (!n || typeof n !== 'object' || seen.has(n)) return
        seen.add(n)
        if (Array.isArray(n)) return n.forEach(walk)
        const el = n as { type?: unknown; props?: Record<string, unknown> }
        if (typeof el.type === 'function') names.push((el.type as { name: string }).name)
        if (el.props) Object.values(el.props).forEach(walk)
      }
      walk(x)
      return names.join(',')
    }
    setSession(plus)
    expect(json(await Today({ searchParams: Promise.resolve({}) }))).toContain('NutritionUpgradeCard')
    setSession(elite)
    const page = json(await Today({ searchParams: Promise.resolve({ date: addDays(today(), -1) }) }))
    expect(page).toContain('AddFood')
    expect(page).not.toContain('NutritionUpgradeCard')
    for (const P of [Plan, Intake, Foods]) expect(json(await (P as () => Promise<unknown>)())).not.toContain('NutritionUpgradeCard')
    asAdmin()
    expect(json(await Coach({ params: Promise.resolve({ id: elite.id }) }))).toContain('PlanEditor')
  })
})
