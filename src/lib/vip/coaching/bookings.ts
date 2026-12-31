import type { MembershipTier, Prisma, VipCoachingBooking, VipCoachingCoach } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import type { VipViewer } from '@/lib/vip/access'
import { allowanceFor, extraContactFor, getCoachingSettings, type CoachingSettings } from './settings'
import { buildSlots, localDate, monthBounds, overlapsHeld, type SlotRange } from './slots'
import { notifyBooking } from './notices'

type Tx = Omit<typeof prisma, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>

/**
 * 1-on-1 coaching calls (the Vital Elite "coaching call twice a month" perk).
 *
 *  • A member books a slot the coach's availability offers (lib/vip/coaching/slots.ts),
 *    within the monthly allowance of their level (lib/vip/coaching/settings.ts).
 *  • The database refuses a double booking: `activeSlot` = "<coachId>|<start>"
 *    is UNIQUE while a booking holds the slot (null once cancelled), and each
 *    booking runs under a per-coach + per-member advisory lock so overlapping
 *    slots with different start times cannot both be taken either.
 *  • Members cancel or reschedule until the coach's cutoff; the team can at any time.
 *  • No payments: extra calls are arranged with the team ("contact us") and
 *    the team books them from the admin page (`extra` = outside the allowance).
 */

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW' | 'CANCELLED'
/** Statuses that hold the coach's time and count toward the member's month. */
export const HOLDING: BookingStatus[] = ['PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW']
export const AGENDA_MAX = 2000
export const NOTES_MAX = 8000

export type CoachingResult<T = unknown> = ({ ok: true } & T) | { ok: false; status: number; error: string }
const fail = (status: number, error: string) => ({ ok: false as const, status, error })

export const slotKey = (coachId: string, startsAt: Date) => `${coachId}|${startsAt.toISOString()}`

// ─── Coaches + slots ─────────────────────────────────────────────────────────

export interface CoachCard {
  id: string
  name: string
  headline: string | null
  bio: string
  photoUrl: string | null
  slotMinutes: number
  cancelCutoffHours: number
}

export const toCoachCard = (c: VipCoachingCoach): CoachCard => ({
  id: c.id,
  name: c.name,
  headline: c.headline,
  bio: c.bio,
  photoUrl: c.photoUrl,
  slotMinutes: c.slotMinutes,
  cancelCutoffHours: c.cancelCutoffHours,
})

export async function listActiveCoaches(): Promise<CoachCard[]> {
  const rows = await prisma.vipCoachingCoach.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })
  return rows.map(toCoachCard)
}

async function heldRanges(coachId: string, from: Date, excludeId?: string, tx: Tx = prisma): Promise<SlotRange[]> {
  return tx.vipCoachingBooking.findMany({
    where: { coachId, status: { in: HOLDING }, endsAt: { gt: new Date(from.getTime() - 86400e3) }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { startsAt: true, endsAt: true },
  })
}

/** Open slots for a coach (soonest first). `excludeBookingId` frees a call being rescheduled. */
export async function openSlots(coachId: string, opts: { now?: Date; excludeBookingId?: string; tz?: string; tx?: Tx } = {}): Promise<SlotRange[]> {
  const tx = opts.tx ?? prisma
  const now = opts.now ?? new Date()
  const coach = await tx.vipCoachingCoach.findUnique({ where: { id: coachId } })
  if (!coach || !coach.active) return []
  const tz = opts.tz ?? (await getCoachingSettings()).timeZone
  const horizonEnd = new Date(now.getTime() + (coach.horizonDays + 2) * 86400e3)
  const [windows, extras, blackouts, held] = await Promise.all([
    tx.vipCoachingWindow.findMany({ where: { coachId } }),
    tx.vipCoachingExtraSlot.findMany({ where: { coachId, endsAt: { gt: now }, startsAt: { lt: horizonEnd } } }),
    tx.vipCoachingBlackout.findMany({ where: { coachId, date: { gte: localDate(new Date(now.getTime() - 86400e3), tz) } } }),
    heldRanges(coachId, now, opts.excludeBookingId, tx),
  ])
  return buildSlots({ coach, windows, extras, blackouts: blackouts.map((b) => b.date), held, now, tz })
}

// ─── Allowance ───────────────────────────────────────────────────────────────

export interface MonthUsage {
  label: string
  allowance: number
  used: number
  remaining: number
  extraContact: boolean
}

/** Calls counted toward the member's allowance in the month that contains `at`. */
async function countInMonth(userId: string, at: Date, tz: string, excludeId?: string, tx: Tx = prisma): Promise<number> {
  const { start, end } = monthBounds(at, tz)
  return tx.vipCoachingBooking.count({
    where: { userId, extra: false, status: { in: HOLDING }, startsAt: { gte: start, lt: end }, ...(excludeId ? { id: { not: excludeId } } : {}) },
  })
}

export async function monthUsage(userId: string, tier: MembershipTier, at = new Date(), s?: CoachingSettings): Promise<MonthUsage> {
  const settings = s ?? (await getCoachingSettings())
  const allowance = allowanceFor(settings, tier)
  const used = await countInMonth(userId, at, settings.timeZone)
  return { label: monthBounds(at, settings.timeZone).label, allowance, used, remaining: Math.max(0, allowance - used), extraContact: extraContactFor(settings, tier) }
}

// ─── Member views ────────────────────────────────────────────────────────────

export interface MemberBooking {
  id: string
  status: BookingStatus
  startsAt: string
  endsAt: string
  agenda: string | null
  shareFitness: boolean
  memberNotes: string | null
  meetingUrl: string | null
  coach: { id: string; name: string; photoUrl: string | null }
  cancelledBy: string | null
  cancelReason: string | null
  /** The member may still cancel or reschedule. */
  changeable: boolean
  cutoffAt: string
  extra: boolean
}

const asStatus = (s: string): BookingStatus => (['PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW', 'CANCELLED'].includes(s) ? (s as BookingStatus) : 'CONFIRMED')

function cutoffOf(b: Pick<VipCoachingBooking, 'startsAt'>, coach: Pick<VipCoachingCoach, 'cancelCutoffHours'> | null): Date {
  return new Date(b.startsAt.getTime() - (coach?.cancelCutoffHours ?? 24) * 3600e3)
}

function toMember(b: VipCoachingBooking, coach: VipCoachingCoach | null, now: Date): MemberBooking {
  const status = asStatus(b.status)
  const cutoff = cutoffOf(b, coach)
  return {
    id: b.id,
    status,
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    agenda: b.agenda,
    shareFitness: b.shareFitness,
    memberNotes: b.memberNotes,
    // The link only for a call that is on.
    meetingUrl: status === 'CONFIRMED' ? b.meetingUrl || coach?.meetingUrl || null : null,
    coach: { id: b.coachId, name: coach?.name ?? 'Coach', photoUrl: coach?.photoUrl ?? null },
    cancelledBy: b.cancelledBy,
    cancelReason: b.cancelReason,
    changeable: (status === 'PENDING' || status === 'CONFIRMED') && now <= cutoff,
    cutoffAt: cutoff.toISOString(),
    extra: b.extra,
  }
}

async function coachMap(ids: string[]) {
  const rows = await prisma.vipCoachingCoach.findMany({ where: { id: { in: [...new Set(ids)] } } })
  return new Map(rows.map((c) => [c.id, c]))
}

export async function listMemberBookings(userId: string, now = new Date()): Promise<{ upcoming: MemberBooking[]; past: MemberBooking[] }> {
  const rows = await prisma.vipCoachingBooking.findMany({ where: { userId }, orderBy: { startsAt: 'desc' }, take: 200 })
  const coaches = await coachMap(rows.map((r) => r.coachId))
  const all = rows.map((r) => toMember(r, coaches.get(r.coachId) ?? null, now))
  const upcoming = all.filter((b) => (b.status === 'PENDING' || b.status === 'CONFIRMED') && new Date(b.endsAt) > now).reverse()
  const past = all.filter((b) => !upcoming.includes(b))
  return { upcoming, past }
}

/** One of the member's own calls (null for anyone else's → 404). */
export async function getMemberBooking(userId: string, id: string, now = new Date()): Promise<MemberBooking | null> {
  const b = await prisma.vipCoachingBooking.findUnique({ where: { id } })
  if (!b || b.userId !== userId) return null
  const coach = await prisma.vipCoachingCoach.findUnique({ where: { id: b.coachId } })
  return toMember(b, coach, now)
}

// ─── Booking ─────────────────────────────────────────────────────────────────

/** Serialise bookings per coach and per member (both locks, always in this order). */
async function lock(tx: Tx, coachId: string, userId: string) {
  await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`coaching:coach:${coachId}`}))) a`
  await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`coaching:member:${userId}`}))) b`
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002'
}

const cleanText = (s: string | null | undefined, max: number) => {
  const t = (s ?? '').replace(/\r\n/g, '\n').trim()
  return t ? t.slice(0, max) : null
}

export interface BookInput {
  coachId: string
  startsAt: Date
  agenda?: string | null
  shareFitness?: boolean
}

/**
 * Inside the transaction: is this slot one the coach offers, free, and
 * within the member's allowance? Returns the slot or an error.
 */
async function checkSlot(
  tx: Tx,
  a: { viewer: Pick<VipViewer, 'userId' | 'accessTier'>; coachId: string; startsAt: Date; now: Date; settings: CoachingSettings; excludeId?: string; skipAllowance?: boolean },
): Promise<CoachingResult<{ slot: SlotRange; coach: VipCoachingCoach }>> {
  const coach = await tx.vipCoachingCoach.findUnique({ where: { id: a.coachId } })
  if (!coach || !coach.active) return fail(404, 'That coach is not taking calls right now.')
  if (!a.skipAllowance) {
    const allowance = allowanceFor(a.settings, a.viewer.accessTier)
    if (allowance <= 0) return fail(403, 'Coaching calls are not part of your membership level.')
    const used = await countInMonth(a.viewer.userId, a.startsAt, a.settings.timeZone, a.excludeId, tx)
    if (used >= allowance) {
      const { label } = monthBounds(a.startsAt, a.settings.timeZone)
      return fail(409, `You have used your ${allowance} coaching ${allowance === 1 ? 'call' : 'calls'} for ${label}.`)
    }
  }
  const slots = await openSlots(a.coachId, { now: a.now, excludeBookingId: a.excludeId, tz: a.settings.timeZone, tx })
  const slot = slots.find((s) => s.startsAt.getTime() === a.startsAt.getTime())
  if (!slot) return fail(409, 'That time is no longer available. Pick another one.')
  // The member's own other calls (any coach) must not overlap.
  const mine = await tx.vipCoachingBooking.findMany({
    where: { userId: a.viewer.userId, status: { in: ['PENDING', 'CONFIRMED'] }, endsAt: { gt: a.now }, ...(a.excludeId ? { id: { not: a.excludeId } } : {}) },
    select: { startsAt: true, endsAt: true },
  })
  if (overlapsHeld(slot, mine, 0)) return fail(409, 'You already have a call at that time.')
  return { ok: true, slot, coach }
}

export async function bookCall(viewer: VipViewer, input: BookInput, now = new Date()): Promise<CoachingResult<{ id: string; status: BookingStatus }>> {
  if (Number.isNaN(input.startsAt.getTime())) return fail(400, 'Pick a time.')
  const settings = await getCoachingSettings()
  try {
    const r = await prisma.$transaction(async (tx) => {
      await lock(tx, input.coachId, viewer.userId)
      const c = await checkSlot(tx, { viewer, coachId: input.coachId, startsAt: input.startsAt, now, settings })
      if (!c.ok) return c
      const status: BookingStatus = c.coach.autoConfirm ? 'CONFIRMED' : 'PENDING'
      const b = await tx.vipCoachingBooking.create({
        data: {
          coachId: c.coach.id,
          userId: viewer.userId,
          startsAt: c.slot.startsAt,
          endsAt: c.slot.endsAt,
          status,
          activeSlot: slotKey(c.coach.id, c.slot.startsAt),
          tier: viewer.accessTier,
          agenda: cleanText(input.agenda, AGENDA_MAX),
          shareFitness: input.shareFitness ?? true,
          confirmedAt: status === 'CONFIRMED' ? now : null,
        },
      })
      return { ok: true as const, id: b.id, status }
    })
    if (r.ok) void notifyBooking('booked', r.id).catch((err) => console.error('[vip/coaching] notice failed:', err))
    return r
  } catch (err) {
    if (isUniqueViolation(err)) return fail(409, 'Someone just took that time. Pick another one.')
    throw err
  }
}

/** Member cancels their own call (until the cutoff). */
export async function memberCancel(viewer: VipViewer, id: string, reason?: string | null, now = new Date()): Promise<CoachingResult> {
  const b = await prisma.vipCoachingBooking.findUnique({ where: { id } })
  if (!b || b.userId !== viewer.userId) return fail(404, 'Not found')
  if (b.status !== 'PENDING' && b.status !== 'CONFIRMED') return fail(409, 'This call can no longer be cancelled.')
  const coach = await prisma.vipCoachingCoach.findUnique({ where: { id: b.coachId } })
  const cutoff = cutoffOf(b, coach)
  if (now > cutoff) return fail(409, `Calls can be cancelled up to ${coach?.cancelCutoffHours ?? 24} hours before the start. Write to the team if something came up.`)
  const { count } = await prisma.vipCoachingBooking.updateMany({
    where: { id, status: { in: ['PENDING', 'CONFIRMED'] } },
    data: { status: 'CANCELLED', activeSlot: null, cancelledAt: now, cancelledBy: 'MEMBER', cancelReason: cleanText(reason, 300) },
  })
  if (count) void notifyBooking('cancelled', id).catch((err) => console.error('[vip/coaching] notice failed:', err))
  return { ok: true }
}

/** Member moves their call to another open slot (same cutoff as cancelling). */
export async function memberReschedule(viewer: VipViewer, id: string, input: { coachId?: string; startsAt: Date }, now = new Date()): Promise<CoachingResult<{ id: string; status: BookingStatus }>> {
  if (Number.isNaN(input.startsAt.getTime())) return fail(400, 'Pick a time.')
  const old = await prisma.vipCoachingBooking.findUnique({ where: { id } })
  if (!old || old.userId !== viewer.userId) return fail(404, 'Not found')
  if (old.status !== 'PENDING' && old.status !== 'CONFIRMED') return fail(409, 'This call can no longer be moved.')
  const oldCoach = await prisma.vipCoachingCoach.findUnique({ where: { id: old.coachId } })
  if (now > cutoffOf(old, oldCoach)) return fail(409, `Calls can be moved up to ${oldCoach?.cancelCutoffHours ?? 24} hours before the start. Write to the team if something came up.`)
  const coachId = input.coachId ?? old.coachId
  const settings = await getCoachingSettings()
  try {
    const r = await prisma.$transaction(async (tx) => {
      await lock(tx, coachId, viewer.userId)
      // An extra call stays an extra call; otherwise the allowance check skips the call being moved.
      const c = await checkSlot(tx, { viewer, coachId, startsAt: input.startsAt, now, settings, excludeId: old.id, skipAllowance: old.extra })
      if (!c.ok) return c
      const fresh = await tx.vipCoachingBooking.updateMany({
        where: { id: old.id, status: { in: ['PENDING', 'CONFIRMED'] } },
        data: { status: 'CANCELLED', activeSlot: null, cancelledAt: now, cancelledBy: 'MEMBER', cancelReason: 'Moved to a new time' },
      })
      if (!fresh.count) return fail(409, 'This call changed in the meantime. Reload and try again.')
      const status: BookingStatus = c.coach.autoConfirm ? 'CONFIRMED' : 'PENDING'
      const b = await tx.vipCoachingBooking.create({
        data: {
          coachId: c.coach.id,
          userId: viewer.userId,
          startsAt: c.slot.startsAt,
          endsAt: c.slot.endsAt,
          status,
          activeSlot: slotKey(c.coach.id, c.slot.startsAt),
          tier: viewer.accessTier,
          agenda: old.agenda,
          shareFitness: old.shareFitness,
          meetingUrl: c.coach.id === old.coachId ? old.meetingUrl : null,
          extra: old.extra,
          rescheduledFromId: old.id,
          confirmedAt: status === 'CONFIRMED' ? now : null,
        },
      })
      return { ok: true as const, id: b.id, status }
    })
    if (r.ok) void notifyBooking('rescheduled', r.id).catch((err) => console.error('[vip/coaching] notice failed:', err))
    return r
  } catch (err) {
    if (isUniqueViolation(err)) return fail(409, 'Someone just took that time. Pick another one.')
    throw err
  }
}

/** Member edits the agenda / sharing of an upcoming call. */
export async function memberUpdate(viewer: VipViewer, id: string, input: { agenda?: string | null; shareFitness?: boolean }): Promise<CoachingResult> {
  const b = await prisma.vipCoachingBooking.findUnique({ where: { id } })
  if (!b || b.userId !== viewer.userId) return fail(404, 'Not found')
  if (b.status !== 'PENDING' && b.status !== 'CONFIRMED') return fail(409, 'This call is over.')
  await prisma.vipCoachingBooking.update({
    where: { id },
    data: { ...(input.agenda !== undefined ? { agenda: cleanText(input.agenda, AGENDA_MAX) } : {}), ...(input.shareFitness !== undefined ? { shareFitness: input.shareFitness } : {}) },
  })
  return { ok: true }
}

// ─── The team ────────────────────────────────────────────────────────────────

export type AdminBookingFilter = 'upcoming' | 'pending' | 'past' | 'cancelled' | 'all'

export interface AdminBookingRow {
  id: string
  status: BookingStatus
  startsAt: string
  endsAt: string
  extra: boolean
  agenda: string | null
  coach: { id: string; name: string }
  member: { id: string; displayName: string; email: string; tier: string }
  hasMemberNotes: boolean
}

export async function memberSummaries(ids: string[]) {
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, email: true, name: true, username: true, membership: { select: { tier: true, status: true } }, vipProfile: { select: { displayName: true } } },
  })
  return new Map(
    users.map((u) => [
      u.id,
      {
        id: u.id,
        displayName: u.vipProfile?.displayName || u.name || u.username || 'Member',
        email: u.email,
        tier: u.membership?.status === 'ACTIVE' ? u.membership.tier : 'NONE',
      },
    ]),
  )
}

export async function listAdminBookings(opts: { filter?: AdminBookingFilter; coachId?: string; now?: Date; take?: number } = {}): Promise<AdminBookingRow[]> {
  const now = opts.now ?? new Date()
  const filter = opts.filter ?? 'upcoming'
  const where: Prisma.VipCoachingBookingWhereInput = {
    ...(opts.coachId ? { coachId: opts.coachId } : {}),
    ...(filter === 'upcoming' ? { status: { in: ['PENDING', 'CONFIRMED'] }, endsAt: { gt: now } } : {}),
    ...(filter === 'pending' ? { status: 'PENDING' } : {}),
    ...(filter === 'past' ? { status: { not: 'CANCELLED' }, startsAt: { lte: now } } : {}),
    ...(filter === 'cancelled' ? { status: 'CANCELLED' } : {}),
  }
  const rows = await prisma.vipCoachingBooking.findMany({ where, orderBy: { startsAt: filter === 'upcoming' || filter === 'pending' ? 'asc' : 'desc' }, take: opts.take ?? 300 })
  const [coaches, members] = await Promise.all([coachMap(rows.map((r) => r.coachId)), memberSummaries(rows.map((r) => r.userId))])
  return rows.map((b) => ({
    id: b.id,
    status: asStatus(b.status),
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    extra: b.extra,
    agenda: b.agenda,
    coach: { id: b.coachId, name: coaches.get(b.coachId)?.name ?? 'Former coach' },
    member: members.get(b.userId) ?? { id: b.userId, displayName: 'Former member', email: '', tier: 'NONE' },
    hasMemberNotes: !!b.memberNotes,
  }))
}

export type AdminAction = 'confirm' | 'cancel' | 'complete' | 'no_show'

export async function adminSetStatus(adminId: string, id: string, action: AdminAction, reason?: string | null, now = new Date()): Promise<CoachingResult> {
  const b = await prisma.vipCoachingBooking.findUnique({ where: { id } })
  if (!b) return fail(404, 'Not found')
  const status = asStatus(b.status)
  if (status === 'CANCELLED') return fail(409, 'This call was cancelled. Book a new one instead.')
  let data: Prisma.VipCoachingBookingUpdateInput
  switch (action) {
    case 'confirm':
      if (status === 'CONFIRMED') return { ok: true }
      data = { status: 'CONFIRMED', confirmedAt: now, completedAt: null }
      break
    case 'cancel':
      data = { status: 'CANCELLED', activeSlot: null, cancelledAt: now, cancelledBy: 'TEAM', cancelReason: cleanText(reason, 300) }
      break
    case 'complete':
    case 'no_show':
      if (b.startsAt > now) return fail(409, 'The call has not started yet.')
      data = action === 'complete' ? { status: 'COMPLETED', completedAt: now } : { status: 'NO_SHOW', completedAt: null }
      break
  }
  await prisma.vipCoachingBooking.update({ where: { id }, data })
  await logAudit({ userId: adminId, action: `vip.coaching.booking.${action}`, entityType: 'VipCoachingBooking', entityId: id, metadata: { memberUserId: b.userId, from: status } })
  if (action === 'cancel') void notifyBooking('cancelled', id).catch((err) => console.error('[vip/coaching] notice failed:', err))
  if (action === 'confirm' && status === 'PENDING') void notifyBooking('confirmed', id).catch((err) => console.error('[vip/coaching] notice failed:', err))
  return { ok: true }
}

export async function adminSaveNotes(adminId: string, id: string, input: { memberNotes?: string | null; privateNotes?: string | null; meetingUrl?: string | null }): Promise<CoachingResult> {
  const b = await prisma.vipCoachingBooking.findUnique({ where: { id } })
  if (!b) return fail(404, 'Not found')
  const memberNotes = input.memberNotes !== undefined ? cleanText(input.memberNotes, NOTES_MAX) : b.memberNotes
  await prisma.vipCoachingBooking.update({
    where: { id },
    data: {
      ...(input.memberNotes !== undefined ? { memberNotes } : {}),
      ...(input.privateNotes !== undefined ? { privateNotes: cleanText(input.privateNotes, NOTES_MAX) } : {}),
      ...(input.meetingUrl !== undefined ? { meetingUrl: cleanText(input.meetingUrl, 500) } : {}),
    },
  })
  await logAudit({
    userId: adminId,
    action: 'vip.coaching.booking.notes',
    entityType: 'VipCoachingBooking',
    entityId: id,
    metadata: { memberUserId: b.userId, memberNotes: input.memberNotes !== undefined, privateNotes: input.privateNotes !== undefined, meetingUrl: input.meetingUrl !== undefined },
  })
  if (input.memberNotes !== undefined && memberNotes && memberNotes !== b.memberNotes) {
    void notifyBooking('notes', id).catch((err) => console.error('[vip/coaching] notice failed:', err))
  }
  return { ok: true }
}

/**
 * The team books a call for a member — any time (not only offered slots),
 * e.g. an extra call arranged after "contact us". `extra` calls do not use
 * the member's allowance. The unique slot key still refuses a double booking.
 */
export async function adminBook(
  adminId: string,
  input: { userId: string; coachId: string; startsAt: Date; minutes?: number; extra: boolean; agenda?: string | null; meetingUrl?: string | null },
  now = new Date(),
): Promise<CoachingResult<{ id: string }>> {
  if (Number.isNaN(input.startsAt.getTime())) return fail(400, 'Pick a date and time.')
  const coach = await prisma.vipCoachingCoach.findUnique({ where: { id: input.coachId } })
  if (!coach) return fail(404, 'Coach not found')
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true, membership: { select: { tier: true, status: true } } } })
  if (!user) return fail(404, 'Member not found')
  const minutes = Math.max(5, Math.min(240, input.minutes ?? coach.slotMinutes))
  const endsAt = new Date(input.startsAt.getTime() + minutes * 60e3)
  try {
    const r = await prisma.$transaction(async (tx) => {
      await lock(tx, coach.id, user.id)
      const held = await heldRanges(coach.id, input.startsAt, undefined, tx)
      if (overlapsHeld({ startsAt: input.startsAt, endsAt }, held, 0)) return fail(409, 'The coach already has a call at that time.')
      const b = await tx.vipCoachingBooking.create({
        data: {
          coachId: coach.id,
          userId: user.id,
          startsAt: input.startsAt,
          endsAt,
          status: 'CONFIRMED',
          confirmedAt: now,
          activeSlot: slotKey(coach.id, input.startsAt),
          tier: user.membership?.status === 'ACTIVE' ? user.membership.tier : 'NONE',
          extra: input.extra,
          agenda: cleanText(input.agenda, AGENDA_MAX),
          meetingUrl: cleanText(input.meetingUrl, 500),
        },
      })
      return { ok: true as const, id: b.id }
    })
    if (r.ok) {
      await logAudit({ userId: adminId, action: 'vip.coaching.booking.create', entityType: 'VipCoachingBooking', entityId: r.id, metadata: { memberUserId: user.id, coachId: coach.id, extra: input.extra } })
      void notifyBooking('booked', r.id, { byTeam: true }).catch((err) => console.error('[vip/coaching] notice failed:', err))
    }
    return r
  } catch (err) {
    if (isUniqueViolation(err)) return fail(409, 'The coach already has a call at that time.')
    throw err
  }
}

/** Admin detail: the booking, coach, member and (if the member shared it) their recent fitness context. */
export async function getAdminBooking(id: string) {
  const b = await prisma.vipCoachingBooking.findUnique({ where: { id } })
  if (!b) return null
  const [coach, members, history] = await Promise.all([
    prisma.vipCoachingCoach.findUnique({ where: { id: b.coachId } }),
    memberSummaries([b.userId]),
    prisma.vipCoachingBooking.findMany({ where: { userId: b.userId, id: { not: b.id } }, orderBy: { startsAt: 'desc' }, take: 10 }),
  ])
  let fitness: null | {
    checkins: Array<{ date: string; sleepHours: number | null; steps: number | null; mood: number | null; energy: number | null; workoutDone: boolean }>
    latestMetric: { date: string; weightKg: number | null; bodyFatPct: number | null; waistCm: number | null } | null
    enrollments: Array<{ programId: string; title: string; slug: string; status: string; completed: number }>
    workouts30d: number
  } = null
  if (b.shareFitness) {
    const since = new Date(Date.now() - 30 * 86400e3)
    const [checkins, metric, enrollments, workouts30d] = await Promise.all([
      prisma.vipCheckin.findMany({ where: { userId: b.userId }, orderBy: { date: 'desc' }, take: 7 }),
      prisma.vipBodyMetric.findFirst({ where: { userId: b.userId }, orderBy: { date: 'desc' } }),
      prisma.vipProgramEnrollment.findMany({
        where: { userId: b.userId },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        include: { program: { select: { id: true, title: true, slug: true } }, _count: { select: { completions: true } } },
      }),
      prisma.vipWorkoutLog.count({ where: { userId: b.userId, finishedAt: { gte: since } } }),
    ])
    fitness = {
      checkins: checkins.map((c) => ({ date: c.date, sleepHours: c.sleepHours, steps: c.steps, mood: c.mood, energy: c.energy, workoutDone: c.workoutDone })),
      latestMetric: metric ? { date: metric.date, weightKg: metric.weightKg, bodyFatPct: metric.bodyFatPct, waistCm: metric.waistCm } : null,
      enrollments: enrollments.map((e) => ({ programId: e.program.id, title: e.program.title, slug: e.program.slug, status: e.status, completed: e._count.completions })),
      workouts30d,
    }
  }
  return {
    booking: { ...b, status: asStatus(b.status) },
    coach,
    member: members.get(b.userId) ?? { id: b.userId, displayName: 'Former member', email: '', tier: 'NONE' },
    history: history.map((h) => ({ id: h.id, status: asStatus(h.status), startsAt: h.startsAt.toISOString() })),
    fitness,
  }
}
