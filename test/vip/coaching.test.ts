import { beforeAll, describe, expect, it, vi } from 'vitest'

// Client components on the pages use the router; the real redirect()/notFound() stay.
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<object>()),
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }),
  usePathname: () => '/admin/vip/coaching',
}))
import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { makeUser, params, req, setSession } from '../helpers'
import * as coachingApi from '@/app/api/vip/coaching/route'
import * as slotsApi from '@/app/api/vip/coaching/slots/route'
import * as bookingsApi from '@/app/api/vip/coaching/bookings/route'
import * as bookingApi from '@/app/api/vip/coaching/bookings/[id]/route'
import * as icsApi from '@/app/api/vip/coaching/bookings/[id]/ics/route'
import * as intakeApi from '@/app/api/vip/coaching/intake/route'
import * as adminCoaches from '@/app/api/admin/vip/coaching/coaches/route'
import * as adminBookings from '@/app/api/admin/vip/coaching/bookings/route'
import * as adminSettings from '@/app/api/admin/vip/coaching/settings/route'
import * as adminPlans from '@/app/api/admin/vip/coaching/plans/route'
import * as programApi from '@/app/api/vip/fitness/programs/[id]/route'
import * as workoutsApi from '@/app/api/vip/fitness/workouts/route'
import { loadVipViewer } from '@/lib/vip/access'
import { bookCall, slotKey } from '@/lib/vip/coaching/bookings'
import { buildSlots, localToUtc, monthBounds } from '@/lib/vip/coaching/slots'
import { allowanceKey, programKey } from '@/lib/vip/coaching/settings'
import { getProgram, getTodaysWorkout, listPrograms } from '@/lib/vip/fitness/programs'
import { notificationType } from '@/lib/vip/notification-types'
import { VIP_NAV } from '@/lib/vip/nav'
import { renderToStaticMarkup } from 'react-dom/server'
import CoachingPage from '@/app/vip/(club)/coaching/page'
import CoachingCallPage from '@/app/vip/(club)/coaching/[id]/page'
import MyPlanPage from '@/app/vip/(club)/coaching/plan/page'
import ProgramsPage from '@/app/vip/(club)/fitness/programs/page'
import AdminCoachingPage from '@/app/admin/vip/coaching/page'
import AdminBookingPage from '@/app/admin/vip/coaching/bookings/[id]/page'
import AdminCoachPage from '@/app/admin/vip/coaching/coaches/[id]/page'
import AdminIntakesPage from '@/app/admin/vip/coaching/intakes/page'
import AdminIntakePage from '@/app/admin/vip/coaching/intakes/[id]/page'

type H = (r: NextRequest, c: { params: Promise<Record<string, unknown>> }) => Promise<Response>
type U = Awaited<ReturnType<typeof makeUser>>
async function as<T = Record<string, unknown>>(u: U | null, fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) {
  setSession(u ? { ...u, role: u.role } : null)
  const res = await (fn as H)(r, params(p))
  const text = await res.text()
  let data: unknown = {}
  try {
    data = JSON.parse(text)
  } catch {
    data = { raw: text }
  }
  return { status: res.status, data: data as T & { error?: string; raw?: string } }
}
const stamp = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const TZ = 'America/New_York'

let admin: U

/** A coach open every day all day, so tests always have slots whatever the clock says. */
async function makeCoach(over: Record<string, unknown> = {}) {
  const r = await as<{ id: string }>(
    admin,
    adminCoaches.POST,
    req('/api/admin/vip/coaching/coaches', {
      body: {
        op: 'coach.upsert',
        name: `ZZ Coach ${stamp()}`,
        bio: '',
        active: true,
        slotMinutes: 30,
        bufferMinutes: 0,
        minNoticeHours: 1,
        horizonDays: 60,
        cancelCutoffHours: 24,
        autoConfirm: true,
        ...over,
      },
    }),
  )
  expect(r.status).toBe(200)
  for (let wd = 0; wd < 7; wd++) {
    const w = await as(admin, adminCoaches.POST, req('/api/admin/vip/coaching/coaches', { body: { op: 'window.add', coachId: r.data.id, weekday: wd, start: '00:00', end: '24:00' } }))
    expect(w.status).toBe(200)
  }
  return r.data.id
}

async function slotsFor(u: U, coachId: string, reschedule?: string): Promise<string[]> {
  const q = new URLSearchParams({ coachId, ...(reschedule ? { reschedule } : {}) })
  const r = await as<{ slots: Array<{ startsAt: string }> }>(u, slotsApi.GET, req(`/api/vip/coaching/slots?${q}`))
  expect(r.status).toBe(200)
  return r.data.slots.map((s) => s.startsAt)
}

/** Slots in one calendar month (the month of a slot two days out), at least `n`. */
function sameMonth(slots: string[], n: number, offset = 100): string[] {
  const { start, end } = monthBounds(new Date(slots[offset]), TZ)
  const out = slots.filter((s) => new Date(s) >= start && new Date(s) < end)
  expect(out.length).toBeGreaterThanOrEqual(n)
  return out
}

const book = (u: U, coachId: string, startsAt: string, extra: Record<string, unknown> = {}) =>
  as<{ id: string; status: string }>(u, bookingsApi.POST, req('/api/vip/coaching/bookings', { body: { coachId, startsAt, agenda: 'Squat form and weekly routine', ...extra } }))

beforeAll(async () => {
  admin = await makeUser({ tag: 'co-admin', role: 'ADMIN' })
  // Defaults: no rows → Vital 0, Vital Plus 0, Vital Elite 2; intake Plus + Elite.
  await prisma.siteSetting.deleteMany({ where: { key: { startsWith: 'vip.coaching.' } } })
})

// ─── Pure slot generation ───────────────────────────────────────────────────
describe('buildSlots', () => {
  const now = new Date('2027-03-01T12:00:00Z') // Monday, 07:00 in New York
  const coach = { slotMinutes: 30, bufferMinutes: 15, minNoticeHours: 2, horizonDays: 7 }

  it('cuts windows into slots with the buffer, respects notice, blackouts and held calls', () => {
    const windows = [{ weekday: 1, startMinute: 9 * 60, endMinute: 11 * 60 }]
    const slots = buildSlots({ coach, windows, extras: [], blackouts: [], held: [], now, tz: TZ })
    const today = slots.filter((s) => s.startsAt < new Date('2027-03-02T00:00:00Z')).map((s) => s.startsAt.toISOString())
    // 9:00, 9:45, 10:30 local (EST = UTC-5) — 10:30 + 30 = 11:00 fits.
    expect(today).toEqual(['2027-03-01T14:00:00.000Z', '2027-03-01T14:45:00.000Z', '2027-03-01T15:30:00.000Z'])
    // Next Monday 9:00 is just past the 7-day horizon.
    expect(slots.some((s) => s.startsAt.toISOString() === '2027-03-08T14:00:00.000Z')).toBe(false)
    expect(buildSlots({ coach: { ...coach, horizonDays: 8 }, windows, extras: [], blackouts: [], held: [], now, tz: TZ }).some((s) => s.startsAt.toISOString() === '2027-03-08T14:00:00.000Z')).toBe(true)

    const blacked = buildSlots({ coach, windows, extras: [], blackouts: ['2027-03-01'], held: [], now, tz: TZ })
    expect(blacked.some((s) => s.startsAt < new Date('2027-03-02T00:00:00Z'))).toBe(false)

    const held = buildSlots({ coach, windows, extras: [], blackouts: [], held: [{ startsAt: new Date('2027-03-01T14:45:00Z'), endsAt: new Date('2027-03-01T15:15:00Z') }], now, tz: TZ })
    expect(held.map((s) => s.startsAt.toISOString())).not.toContain('2027-03-01T14:45:00.000Z')

    const late = buildSlots({ coach, windows, extras: [], blackouts: [], held: [], now: new Date('2027-03-01T13:30:00Z'), tz: TZ })
    expect(late[0].startsAt.toISOString()).toBe('2027-03-01T15:30:00.000Z') // 9:00 and 9:45 are inside the 2-hour notice
  })

  it('extra blocks count even on a day off, and local time follows DST', () => {
    const extras = [{ startsAt: localToUtc('2027-03-02', 18 * 60, TZ), endsAt: localToUtc('2027-03-02', 19 * 60, TZ) }]
    const s = buildSlots({ coach, windows: [], extras, blackouts: ['2027-03-02'], held: [], now, tz: TZ })
    expect(s.map((x) => x.startsAt.toISOString())).toEqual(['2027-03-02T23:00:00.000Z'])
    // After the March DST change New York is UTC-4.
    expect(localToUtc('2027-03-15', 9 * 60, TZ).toISOString()).toBe('2027-03-15T13:00:00.000Z')
  })
})

// ─── Admin auth ─────────────────────────────────────────────────────────────
describe('admin auth', () => {
  it('admin coaching APIs refuse members and anonymous visitors', async () => {
    const member = await makeUser({ tag: 'co-auth-m', tier: 'PREMIUM' })
    for (const who of [null, member]) {
      expect((await as(who, adminCoaches.POST, req('/api/admin/vip/coaching/coaches', { body: { op: 'coach.delete', id: 'x' } }))).status).toBe(401)
      expect((await as(who, adminBookings.GET, req('/api/admin/vip/coaching/bookings'))).status).toBe(401)
      expect((await as(who, adminBookings.POST, req('/api/admin/vip/coaching/bookings', { body: { op: 'status', id: 'x', action: 'cancel' } }))).status).toBe(401)
      expect((await as(who, adminSettings.GET, req('/api/admin/vip/coaching/settings'))).status).toBe(401)
      expect((await as(who, adminSettings.PUT, req('/api/admin/vip/coaching/settings', { method: 'PUT', body: { allowance: { CLUB: 9 } } }))).status).toBe(401)
      expect((await as(who, adminPlans.POST, req('/api/admin/vip/coaching/plans', { body: { op: 'plan.delete', programId: 'x' } }))).status).toBe(401)
    }
    expect(await prisma.siteSetting.findUnique({ where: { key: allowanceKey('CLUB') } })).toBeNull()
  })

  it('member APIs need a signed-in member', async () => {
    const lapsed = await makeUser({ tag: 'co-auth-none' })
    expect((await as(null, coachingApi.GET, req('/api/vip/coaching'))).status).toBe(401)
    expect((await as(lapsed, coachingApi.GET, req('/api/vip/coaching'))).status).toBe(403)
    expect((await as(lapsed, bookingsApi.POST, req('/api/vip/coaching/bookings', { body: { coachId: 'x', startsAt: new Date().toISOString() } }))).status).toBe(403)
    expect((await as(lapsed, intakeApi.POST, req('/api/vip/coaching/intake', { body: {} }))).status).toBe(403)
  })
})

// ─── Allowance per level ────────────────────────────────────────────────────
describe('monthly allowance per level', () => {
  let coachId: string
  beforeAll(async () => {
    coachId = await makeCoach()
  })

  it('Vital and Vital Plus have no calls by default; Vital Elite has two a month', async () => {
    const club = await makeUser({ tag: 'co-al-club', tier: 'CLUB' })
    const plus = await makeUser({ tag: 'co-al-plus', tier: 'PLUS' })
    const elite = await makeUser({ tag: 'co-al-elite', tier: 'PREMIUM' })
    const slots = await slotsFor(elite, coachId)
    const month = sameMonth(slots, 4)

    for (const u of [club, plus]) {
      const r = await book(u, coachId, month[0])
      expect(r.status).toBe(403)
      const s = await as<{ usage: { allowance: number } }>(u, coachingApi.GET, req('/api/vip/coaching'))
      expect(s.data.usage.allowance).toBe(0)
    }

    expect((await book(elite, coachId, month[0])).status).toBe(201)
    expect((await book(elite, coachId, month[2])).status).toBe(201)
    const third = await book(elite, coachId, month[4])
    expect(third.status).toBe(409)
    expect(third.data.error).toMatch(/used your 2 coaching calls/)
    const s = await as<{ usage: { allowance: number; used: number; remaining: number } }>(elite, coachingApi.GET, req('/api/vip/coaching'))
    expect(s.data.usage.allowance).toBe(2)
    // The summary is for the current month; the booked calls may be next month.
    expect(s.data.usage.remaining).toBe(2 - s.data.usage.used)

    // A call in another month uses that month's allowance.
    const { end } = monthBounds(new Date(month[0]), TZ)
    const next = slots.find((x) => new Date(x) >= end)
    if (next) expect((await book(elite, coachId, next)).status).toBe(201)

    // Cancelling one frees it up again.
    const mine = await prisma.vipCoachingBooking.findFirst({ where: { userId: elite.id, startsAt: new Date(month[2]) } })
    await as(admin, adminBookings.POST, req('/api/admin/vip/coaching/bookings', { body: { op: 'status', id: mine!.id, action: 'cancel', reason: 'Coach travelling' } }))
    expect((await book(elite, coachId, month[4])).status).toBe(201)
  })

  it('the admin changes the allowance per level', async () => {
    const plus = await makeUser({ tag: 'co-al-plus2', tier: 'PLUS' })
    const put = await as(admin, adminSettings.PUT, req('/api/admin/vip/coaching/settings', { method: 'PUT', body: { allowance: { PLUS: 1 }, extraContact: { PLUS: true } } }))
    expect(put.status).toBe(200)
    expect(await prisma.auditLog.count({ where: { action: 'vip.coaching.settings' } })).toBeGreaterThan(0)
    const month = sameMonth(await slotsFor(plus, coachId), 3, 200)
    expect((await book(plus, coachId, month[1])).status).toBe(201)
    expect((await book(plus, coachId, month[3])).status).toBe(409)
    const s = await as<{ usage: { extraContact: boolean } }>(plus, coachingApi.GET, req('/api/vip/coaching'))
    expect(s.data.usage.extraContact).toBe(true)
    // The team books an extra call outside the allowance.
    const extra = await as<{ id: string }>(admin, adminBookings.POST, req('/api/admin/vip/coaching/bookings', { body: { op: 'book', email: plus.email, coachId, date: '2027-06-15', time: '10:00', extra: true } }))
    expect(extra.status).toBe(201)
    expect((await prisma.vipCoachingBooking.findUnique({ where: { id: extra.data.id } }))!.extra).toBe(true)
    await as(admin, adminSettings.PUT, req('/api/admin/vip/coaching/settings', { method: 'PUT', body: { allowance: { PLUS: 0 }, extraContact: { PLUS: false } } }))
  })
})

// ─── No double booking ──────────────────────────────────────────────────────
describe('double booking', () => {
  it('a slot taken by one member is gone for the next, and the database refuses a duplicate', async () => {
    const coachId = await makeCoach()
    const a = await makeUser({ tag: 'co-db-a', tier: 'PREMIUM' })
    const b = await makeUser({ tag: 'co-db-b', tier: 'PREMIUM' })
    const [first] = await slotsFor(a, coachId)
    expect((await book(a, coachId, first)).status).toBe(201)
    const again = await book(b, coachId, first)
    expect(again.status).toBe(409)
    expect(await slotsFor(b, coachId)).not.toContain(first)

    // DB-level: a unique index on the slot key ("<coachId>|<start>") while a call holds the slot. (A raw duplicate
    // insert is not exercised here: the throwaway PGlite socket drops the connection on a unique violation.)
    const idx = await prisma.$queryRaw<Array<{ indexdef: string }>>`SELECT indexdef FROM pg_indexes WHERE tablename = 'vip_coaching_bookings' AND indexdef ILIKE '%UNIQUE%activeSlot%'`
    expect(idx.length).toBe(1)
    expect((await prisma.vipCoachingBooking.findFirst({ where: { coachId, userId: a.id } }))!.activeSlot).toBe(slotKey(coachId, new Date(first)))
    expect(await prisma.vipCoachingBooking.count({ where: { coachId, startsAt: new Date(first), status: { not: 'CANCELLED' } } })).toBe(1)
  })

  it('two members racing for the same slot: exactly one gets it', async () => {
    const coachId = await makeCoach()
    const a = await makeUser({ tag: 'co-race-a', tier: 'PREMIUM' })
    const b = await makeUser({ tag: 'co-race-b', tier: 'PREMIUM' })
    const slot = (await slotsFor(a, coachId))[5]
    const [va, vb] = [(await loadVipViewer(a.id))!, (await loadVipViewer(b.id))!]
    const results = await Promise.all([bookCall(va, { coachId, startsAt: new Date(slot) }), bookCall(vb, { coachId, startsAt: new Date(slot) })])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.find((r) => !r.ok)).toMatchObject({ status: 409 })
  })

  it('a cancelled call frees the slot for someone else', async () => {
    const coachId = await makeCoach({ cancelCutoffHours: 0 })
    const a = await makeUser({ tag: 'co-free-a', tier: 'PREMIUM' })
    const b = await makeUser({ tag: 'co-free-b', tier: 'PREMIUM' })
    const slot = (await slotsFor(a, coachId))[10]
    const r = await book(a, coachId, slot)
    expect((await as(a, bookingApi.POST, req(`/api/vip/coaching/bookings/${r.data.id}`, { body: { action: 'cancel' } }), { id: r.data.id })).status).toBe(200)
    expect((await book(b, coachId, slot)).status).toBe(201)
  })
})

// ─── Cancel cutoff + reschedule ─────────────────────────────────────────────
describe('cancel and reschedule cutoff', () => {
  it('members cannot cancel or move inside the cutoff; the team still can', async () => {
    const coachId = await makeCoach({ cancelCutoffHours: 24 * 14 })
    const m = await makeUser({ tag: 'co-cut', tier: 'PREMIUM' })
    const slots = await slotsFor(m, coachId)
    const r = await book(m, coachId, slots[3])
    expect(r.status).toBe(201)
    const id = r.data.id
    const cancel = await as(m, bookingApi.POST, req(`/api/vip/coaching/bookings/${id}`, { body: { action: 'cancel' } }), { id })
    expect(cancel.status).toBe(409)
    expect(cancel.data.error).toMatch(/up to 336 hours before/)
    const move = await as(m, bookingApi.POST, req(`/api/vip/coaching/bookings/${id}`, { body: { action: 'reschedule', startsAt: slots[8] } }), { id })
    expect(move.status).toBe(409)
    const view = await as<{ booking: { changeable: boolean } }>(m, bookingApi.GET, req(`/api/vip/coaching/bookings/${id}`), { id })
    expect(view.data.booking.changeable).toBe(false)
    expect((await as(admin, adminBookings.POST, req('/api/admin/vip/coaching/bookings', { body: { op: 'status', id, action: 'cancel' } }))).status).toBe(200)
    const row = await prisma.vipCoachingBooking.findUnique({ where: { id } })
    expect(row).toMatchObject({ status: 'CANCELLED', cancelledBy: 'TEAM', activeSlot: null })
    expect(await prisma.auditLog.count({ where: { entityId: id, action: 'vip.coaching.booking.cancel' } })).toBe(1)
  })

  it('outside the cutoff a member moves a call without using another allowance', async () => {
    const coachId = await makeCoach({ cancelCutoffHours: 0 })
    const m = await makeUser({ tag: 'co-move', tier: 'PREMIUM' })
    const month = sameMonth(await slotsFor(m, coachId), 4)
    const one = await book(m, coachId, month[0])
    const two = await book(m, coachId, month[2])
    expect([one.status, two.status]).toEqual([201, 201])
    // The member's own call does not block its own time while moving.
    const moveSlots = await slotsFor(m, coachId, one.data.id)
    expect(moveSlots).toContain(month[0])
    const moved = await as<{ id: string }>(m, bookingApi.POST, req(`/api/vip/coaching/bookings/${one.data.id}`, { body: { action: 'reschedule', startsAt: month[3] } }), { id: one.data.id })
    expect(moved.status).toBe(200)
    expect((await prisma.vipCoachingBooking.findUnique({ where: { id: one.data.id } }))!.status).toBe('CANCELLED')
    expect((await prisma.vipCoachingBooking.findUnique({ where: { id: moved.data.id } }))!.rescheduledFromId).toBe(one.data.id)
    // Someone else's call is a 404.
    const other = await makeUser({ tag: 'co-move-o', tier: 'PREMIUM' })
    expect((await as(other, bookingApi.POST, req(`/api/vip/coaching/bookings/${two.data.id}`, { body: { action: 'cancel' } }), { id: two.data.id })).status).toBe(404)
    expect((await as(other, icsApi.GET, req(`/api/vip/coaching/bookings/${two.data.id}/ics`), { id: two.data.id })).status).toBe(404)
  })

  it('the calendar file, notices and coach notes', async () => {
    const coachId = await makeCoach()
    const m = await makeUser({ tag: 'co-ics', tier: 'PREMIUM' })
    const r = await book(m, coachId, (await slotsFor(m, coachId))[2])
    const ics = await as(m, icsApi.GET, req(`/api/vip/coaching/bookings/${r.data.id}/ics`), { id: r.data.id })
    expect(ics.status).toBe(200)
    expect(ics.data.raw).toContain('BEGIN:VCALENDAR')
    expect(ics.data.raw).toContain(`UID:coaching-${r.data.id}@vitalityproject.vip`)
    expect(ics.data.raw).not.toMatch(/https?:\/\/[^\s]*zoom|meet\.google/i)
    await new Promise((res) => setTimeout(res, 50))
    expect(await prisma.vipNotification.count({ where: { userId: m.id, type: 'coaching.booked' } })).toBe(1)
    for (const k of ['coaching.booked', 'coaching.cancelled', 'coaching.notes', 'training.plan_ready', 'admin.coaching_booking', 'admin.training_intake']) {
      expect(notificationType(k).defaultEmail, k).toBe(false)
    }
    const notes = await as(admin, adminBookings.POST, req('/api/admin/vip/coaching/bookings', { body: { op: 'notes', id: r.data.id, memberNotes: 'Keep the tempo slow on the way down.', privateNotes: 'Team only line' } }))
    expect(notes.status).toBe(200)
    const view = await as<{ booking: Record<string, unknown> }>(m, bookingApi.GET, req(`/api/vip/coaching/bookings/${r.data.id}`), { id: r.data.id })
    expect(view.data.booking.memberNotes).toBe('Keep the tempo slow on the way down.')
    expect(JSON.stringify(view.data)).not.toContain('Team only line')
  })
})

// ─── Custom programs ────────────────────────────────────────────────────────
describe('training intake + private programs', () => {
  it('intake is open to Vital Plus and up by default; updates until the team starts', async () => {
    const club = await makeUser({ tag: 'co-in-club', tier: 'CLUB' })
    const plus = await makeUser({ tag: 'co-in-plus', tier: 'PLUS' })
    const body = { goals: 'Build strength for trail running', experience: 'Some experience (under a year)', equipment: 'Dumbbells and a bench', daysPerWeek: 3 }
    expect((await as(club, intakeApi.POST, req('/api/vip/coaching/intake', { body }))).status).toBe(403)
    const first = await as<{ id: string }>(plus, intakeApi.POST, req('/api/vip/coaching/intake', { body }))
    expect(first.status).toBe(201)
    const upd = await as<{ id: string; updated: boolean }>(plus, intakeApi.POST, req('/api/vip/coaching/intake', { body: { ...body, daysPerWeek: 4 } }))
    expect(upd.data).toMatchObject({ id: first.data.id, updated: true })
    await as(admin, adminPlans.POST, req('/api/admin/vip/coaching/plans', { body: { op: 'intake.status', id: first.data.id, status: 'IN_PROGRESS', teamNotes: 'secret team note' } }))
    expect((await as(plus, intakeApi.POST, req('/api/vip/coaching/intake', { body }))).status).toBe(409)
    const mine = await as(plus, intakeApi.GET, req('/api/vip/coaching/intake'))
    expect(JSON.stringify(mine.data)).not.toContain('secret team note')
    // The admin opens it to Vital too.
    await as(admin, adminSettings.PUT, req('/api/admin/vip/coaching/settings', { method: 'PUT', body: { program: { CLUB: true } } }))
    expect((await as(club, intakeApi.POST, req('/api/vip/coaching/intake', { body }))).status).toBe(201)
    await prisma.siteSetting.deleteMany({ where: { key: programKey('CLUB') } })
  })

  it('a program built for one member is visible only to that member, and runs on normal enrolment', async () => {
    const owner = await makeUser({ tag: 'co-pp-owner', tier: 'PLUS' })
    const other = await makeUser({ tag: 'co-pp-other', tier: 'PREMIUM' })
    const ex = await prisma.vipExercise.create({ data: { slug: `zz-ex-${stamp()}`, name: 'ZZ Goblet squat', published: true } })
    const src = await prisma.vipProgram.create({
      data: {
        slug: `zz-src-${stamp()}`,
        title: 'ZZ Public foundations',
        published: true,
        weeks: { create: { weekNumber: 1, days: { create: { dayNumber: 1, title: 'Day 1', workouts: { create: { title: 'Lower', prescriptions: { create: { exerciseId: ex.id, sets: 3, reps: '10' } } } } } } } },
      },
    })
    const created = await as<{ programId: string }>(admin, adminPlans.POST, req('/api/admin/vip/coaching/plans', { body: { op: 'plan.create', email: owner.email, sourceProgramId: src.id, title: 'ZZ Custom plan', note: 'Start with week 1.' } }))
    expect(created.status).toBe(201)
    const pid = created.data.programId
    const copy = await prisma.vipProgram.findUnique({ where: { id: pid }, include: { weeks: { include: { days: { include: { workouts: { include: { prescriptions: true } } } } } } } })
    expect(copy!.published).toBe(false)
    expect(copy!.weeks[0].days[0].workouts[0].prescriptions[0].exerciseId).toBe(ex.id)
    expect((await as(admin, adminPlans.POST, req('/api/admin/vip/coaching/plans', { body: { op: 'plan.deliver', programId: pid } }))).status).toBe(200)
    expect(await prisma.vipNotification.count({ where: { userId: owner.id, type: 'training.plan_ready' } })).toBe(1)

    // The owner: on My plan, not in the public catalogue, opens and enrols.
    expect((await listPrograms(owner.id, 'PLUS', 'assigned')).map((p) => p.id)).toEqual([pid])
    expect((await listPrograms(owner.id, 'PLUS')).some((p) => p.id === pid)).toBe(false)
    expect((await listPrograms(owner.id, 'PLUS')).some((p) => p.id === src.id)).toBe(true)
    expect(await getProgram(copy!.slug, owner.id, 'PLUS')).not.toBeNull()
    expect((await as(owner, programApi.POST, req(`/api/vip/fitness/programs/${pid}`, { body: { action: 'enroll' } }), { id: pid })).status).toBe(200)
    expect((await getTodaysWorkout(owner.id, 'PLUS'))?.program.id).toBe(pid)
    const w = await as(owner, workoutsApi.POST, req('/api/vip/fitness/workouts', { body: { programDayId: copy!.weeks[0].days[0].id } }))
    expect(w.status).toBeLessThan(300)

    // Anyone else: nowhere to be found.
    expect((await listPrograms(other.id, 'PREMIUM', 'assigned')).length).toBe(0)
    expect((await listPrograms(other.id, 'PREMIUM')).some((p) => p.id === pid)).toBe(false)
    expect(await getProgram(copy!.slug, other.id, 'PREMIUM')).toBeNull()
    expect((await as(other, programApi.POST, req(`/api/vip/fitness/programs/${pid}`, { body: { action: 'enroll' } }), { id: pid })).status).toBe(404)
    expect((await as(other, workoutsApi.POST, req('/api/vip/fitness/workouts', { body: { programDayId: copy!.weeks[0].days[0].id } }))).status).toBe(404)

    // The last assignee cannot be removed (it would turn public); a public program cannot be assigned.
    expect((await as(admin, adminPlans.POST, req('/api/admin/vip/coaching/plans', { body: { op: 'plan.unassign', programId: pid, userId: owner.id } }))).status).toBe(409)
    expect((await as(admin, adminPlans.POST, req('/api/admin/vip/coaching/plans', { body: { op: 'plan.assign', programId: src.id, userId: other.id } }))).status).toBe(409)
    expect(await prisma.vipProgramAssignment.count({ where: { programId: src.id } })).toBe(0)
    expect(await prisma.auditLog.count({ where: { entityId: pid, action: { in: ['vip.coaching.plan.create', 'vip.coaching.plan.deliver'] } } })).toBe(2)
  })
})

describe('navigation', () => {
  it('the clubhouse nav links the coaching pages', () => {
    expect(VIP_NAV.find((n) => n.key === 'coaching')?.href).toBe('/coaching')
    expect(VIP_NAV.find((n) => n.key === 'training-plan')?.href).toBe('/coaching/plan')
  })
})

describe('pages render with real rows', () => {
  it('member pages: calls, one call, my plan, programs; admin pages: bookings, booking, coach, intakes', async () => {
    const html = (el: unknown) => renderToStaticMarkup(el as React.ReactElement)
    const coachId = await makeCoach({ meetingUrl: 'https://meet.vitalityproject.global/kevin' })
    const elite = await makeUser({ tag: 'co-pg-elite', tier: 'PREMIUM' })
    const club = await makeUser({ tag: 'co-pg-club', tier: 'CLUB' })
    const r = await book(elite, coachId, (await slotsFor(elite, coachId))[4])
    const intake = await as<{ id: string }>(elite, intakeApi.POST, req('/api/vip/coaching/intake', { body: { goals: 'Run a faster 10k this spring', experience: 'New to training', equipment: 'None', daysPerWeek: 2 } }))

    setSession(elite)
    const calls = html(await CoachingPage())
    expect(calls).toContain('data-testid="calls-left"')
    expect(calls).toContain('data-testid="upcoming-calls"')
    const call = html(await CoachingCallPage({ params: Promise.resolve({ id: r.data.id }) }))
    expect(call).toContain('Join the call')
    expect(call).toContain('https://meet.vitalityproject.global/kevin')
    expect(html(await MyPlanPage())).toContain('data-testid="intake-status"')
    html(await ProgramsPage())

    setSession(club)
    expect(html(await CoachingPage())).toContain('data-testid="coaching-locked"')
    expect(html(await MyPlanPage())).toContain('data-testid="plan-locked"')
    // Someone else's call is a 404.
    await expect(CoachingCallPage({ params: Promise.resolve({ id: r.data.id }) })).rejects.toMatchObject({ digest: expect.stringContaining('404') })

    setSession({ ...admin, role: 'ADMIN' })
    expect(html(await AdminCoachingPage({ searchParams: Promise.resolve({}) }))).toContain('data-testid="coaching-bookings"')
    const detail = html(await AdminBookingPage({ params: Promise.resolve({ id: r.data.id }) }))
    expect(detail).toContain('Squat form and weekly routine')
    expect(detail).toContain('data-testid="booking-fitness"')
    expect(html(await AdminCoachPage({ params: Promise.resolve({ id: coachId }) }))).toContain('data-testid="coach-windows"')
    expect(html(await AdminIntakesPage({ searchParams: Promise.resolve({ status: 'ALL' }) }))).toContain('data-testid="intake-queue"')
    expect(html(await AdminIntakePage({ params: Promise.resolve({ id: intake.data.id }) }))).toContain('Run a faster 10k this spring')
    setSession(null)
  })
})
