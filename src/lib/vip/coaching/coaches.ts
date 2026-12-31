import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { getCoachingSettings } from './settings'
import { localToUtc, type SlotRange } from './slots'
import type { CoachingResult } from './bookings'

/**
 * Coach profiles and their availability (admin only). Times the team enters
 * are wall-clock times in the Clubhouse time zone (vip.timeZone).
 */

const fail = (status: number, error: string) => ({ ok: false as const, status, error })

export interface CoachInput {
  id?: string
  name: string
  headline?: string | null
  bio?: string
  photoUrl?: string | null
  userId?: string | null
  meetingUrl?: string | null
  active: boolean
  sortOrder?: number
  slotMinutes: number
  bufferMinutes: number
  minNoticeHours: number
  horizonDays: number
  cancelCutoffHours: number
  autoConfirm: boolean
}

const orNull = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null)

export async function upsertCoach(adminId: string, input: CoachInput): Promise<CoachingResult<{ id: string }>> {
  if (input.userId) {
    const u = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } })
    if (!u) return fail(400, 'No account with that id.')
  }
  const data = {
    name: input.name.trim(),
    headline: orNull(input.headline),
    bio: (input.bio ?? '').trim(),
    photoUrl: orNull(input.photoUrl),
    userId: orNull(input.userId),
    meetingUrl: orNull(input.meetingUrl),
    active: input.active,
    sortOrder: input.sortOrder ?? 0,
    slotMinutes: input.slotMinutes,
    bufferMinutes: input.bufferMinutes,
    minNoticeHours: input.minNoticeHours,
    horizonDays: input.horizonDays,
    cancelCutoffHours: input.cancelCutoffHours,
    autoConfirm: input.autoConfirm,
  }
  const row = input.id ? await prisma.vipCoachingCoach.update({ where: { id: input.id }, data }) : await prisma.vipCoachingCoach.create({ data })
  await logAudit({ userId: adminId, action: input.id ? 'vip.coaching.coach.update' : 'vip.coaching.coach.create', entityType: 'VipCoachingCoach', entityId: row.id })
  return { ok: true, id: row.id }
}

/** Delete a coach with no upcoming calls (past calls keep their history as "Former coach"). */
export async function deleteCoach(adminId: string, id: string): Promise<CoachingResult> {
  const upcoming = await prisma.vipCoachingBooking.count({ where: { coachId: id, status: { in: ['PENDING', 'CONFIRMED'] }, endsAt: { gt: new Date() } } })
  if (upcoming > 0) return fail(409, `This coach has ${upcoming} upcoming ${upcoming === 1 ? 'call' : 'calls'}. Cancel or move them first, or switch the coach off instead.`)
  await prisma.$transaction([
    prisma.vipCoachingWindow.deleteMany({ where: { coachId: id } }),
    prisma.vipCoachingExtraSlot.deleteMany({ where: { coachId: id } }),
    prisma.vipCoachingBlackout.deleteMany({ where: { coachId: id } }),
    prisma.vipCoachingCoach.delete({ where: { id } }),
  ])
  await logAudit({ userId: adminId, action: 'vip.coaching.coach.delete', entityType: 'VipCoachingCoach', entityId: id })
  return { ok: true }
}

async function coachExists(id: string) {
  return !!(await prisma.vipCoachingCoach.findUnique({ where: { id }, select: { id: true } }))
}

export async function addWindow(adminId: string, coachId: string, w: { weekday: number; startMinute: number; endMinute: number }): Promise<CoachingResult<{ id: string }>> {
  if (!(await coachExists(coachId))) return fail(404, 'Coach not found')
  if (w.endMinute <= w.startMinute) return fail(400, 'The end time must be after the start time.')
  const same = await prisma.vipCoachingWindow.findMany({ where: { coachId, weekday: w.weekday } })
  if (same.some((o) => w.startMinute < o.endMinute && w.endMinute > o.startMinute)) return fail(409, 'That overlaps another window on the same day.')
  const row = await prisma.vipCoachingWindow.create({ data: { coachId, ...w } })
  await logAudit({ userId: adminId, action: 'vip.coaching.window.add', entityType: 'VipCoachingCoach', entityId: coachId, metadata: w })
  return { ok: true, id: row.id }
}

/** One-off extra availability on a local date, "HH:MM" minutes. */
export async function addExtra(adminId: string, coachId: string, a: { date: string; startMinute: number; endMinute: number; note?: string | null }): Promise<CoachingResult<{ id: string }>> {
  if (!(await coachExists(coachId))) return fail(404, 'Coach not found')
  if (a.endMinute <= a.startMinute) return fail(400, 'The end time must be after the start time.')
  const { timeZone } = await getCoachingSettings()
  const range: SlotRange = { startsAt: localToUtc(a.date, a.startMinute, timeZone), endsAt: localToUtc(a.date, a.endMinute, timeZone) }
  if (range.endsAt <= new Date()) return fail(400, 'That time has already passed.')
  const row = await prisma.vipCoachingExtraSlot.create({ data: { coachId, ...range, note: orNull(a.note) } })
  await logAudit({ userId: adminId, action: 'vip.coaching.extra.add', entityType: 'VipCoachingCoach', entityId: coachId, metadata: { startsAt: range.startsAt, endsAt: range.endsAt } })
  return { ok: true, id: row.id }
}

export async function addBlackout(adminId: string, coachId: string, date: string, note?: string | null): Promise<CoachingResult<{ id: string }>> {
  if (!(await coachExists(coachId))) return fail(404, 'Coach not found')
  const row = await prisma.vipCoachingBlackout.upsert({ where: { coachId_date: { coachId, date } }, update: { note: orNull(note) }, create: { coachId, date, note: orNull(note) } })
  await logAudit({ userId: adminId, action: 'vip.coaching.blackout.add', entityType: 'VipCoachingCoach', entityId: coachId, metadata: { date } })
  return { ok: true, id: row.id }
}

export async function removeAvailability(adminId: string, kind: 'window' | 'extra' | 'blackout', id: string): Promise<CoachingResult> {
  const del =
    kind === 'window'
      ? await prisma.vipCoachingWindow.deleteMany({ where: { id } })
      : kind === 'extra'
        ? await prisma.vipCoachingExtraSlot.deleteMany({ where: { id } })
        : await prisma.vipCoachingBlackout.deleteMany({ where: { id } })
  if (!del.count) return fail(404, 'Not found')
  await logAudit({ userId: adminId, action: `vip.coaching.${kind}.remove`, entityType: `VipCoaching${kind}`, entityId: id })
  return { ok: true }
}

export async function getCoachAdmin(id: string) {
  const coach = await prisma.vipCoachingCoach.findUnique({ where: { id } })
  if (!coach) return null
  const today = new Date()
  const [windows, extras, blackouts, upcoming] = await Promise.all([
    prisma.vipCoachingWindow.findMany({ where: { coachId: id }, orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] }),
    prisma.vipCoachingExtraSlot.findMany({ where: { coachId: id, endsAt: { gt: today } }, orderBy: { startsAt: 'asc' } }),
    prisma.vipCoachingBlackout.findMany({ where: { coachId: id }, orderBy: { date: 'asc' } }),
    prisma.vipCoachingBooking.count({ where: { coachId: id, status: { in: ['PENDING', 'CONFIRMED'] }, endsAt: { gt: today } } }),
  ])
  return { coach, windows, extras, blackouts, upcoming }
}
