import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { awardPoints, findKeyedTransaction, InsufficientPointsError, spendPoints, type Tx } from './points'
import { getEarningRule } from './earning'
import { EARN_REVERSAL_PREFIX } from './badges'

/**
 * Event attendance roster (vip_event_attendance, migration 015).
 *
 * Two things decide whether a member attended a session:
 *   • joinedAt — set the first time they open the Join link while the
 *     session is live (/api/vip/events/:id/join);
 *   • status — the team's call on /admin/vip/events/:id: ATTENDED or ABSENT.
 *     null = not reviewed, so the join decides.
 *
 * Attendance points (earning rule `vip.points.event`) always follow the
 * effective state through the shared ledger (lib/vip/points.ts):
 *   • the first award uses the join key `event:<eventId>:<userId>`, so a
 *     member who is marked attended and then also joins is never paid twice;
 *   • every later correction is a keyed ledger line —
 *     `event:<eventId>:<userId>:adj:<n>` (award) or
 *     `reverse-earn:event:<eventId>:<userId>:adj:<n>` (take back; counted as a
 *     reversed earn by lifetimeEarned, so badges and milestones stay honest);
 *   • the net of those lines is reconciled to the target under a row lock,
 *     so repeating the same call, or two admins clicking at once, changes
 *     nothing the second time.
 */

export type AttendanceStatus = 'ATTENDED' | 'ABSENT'

const baseKey = (eventId: string, userId: string) => `event:${eventId}:${userId}`

/** Net attendance points already on the ledger for one member and one session. */
async function netPoints(tx: Tx, eventId: string, userId: string): Promise<{ net: number; baseAward: number | null }> {
  const base = baseKey(eventId, userId)
  const rows = await tx.loyaltyTransaction.findMany({
    where: {
      OR: [
        { idempotencyKey: base },
        { idempotencyKey: { startsWith: `${base}:adj:` } },
        { idempotencyKey: { startsWith: `${EARN_REVERSAL_PREFIX}${base}:adj:` } },
      ],
    },
    select: { idempotencyKey: true, points: true },
  })
  return {
    net: rows.reduce((s, r) => s + r.points, 0),
    baseAward: rows.find((r) => r.idempotencyKey === base)?.points ?? null,
  }
}

interface LockedRow {
  id: string
  status: string | null
  joinedAt: Date | null
  adjustSeq: number
}

async function lockRow(tx: Tx, eventId: string, userId: string): Promise<LockedRow> {
  await tx.$executeRaw`
    INSERT INTO vip_event_attendance (id, "eventId", "userId", "adjustSeq", "createdAt", "updatedAt")
    VALUES (${`att_${crypto.randomUUID()}`}, ${eventId}, ${userId}, 0, now(), now())
    ON CONFLICT ("eventId", "userId") DO NOTHING`
  const rows = await tx.$queryRaw<LockedRow[]>`
    SELECT id, status, "joinedAt", "adjustSeq" FROM vip_event_attendance
    WHERE "eventId" = ${eventId} AND "userId" = ${userId}
    FOR UPDATE`
  return rows[0]
}

/** Effective attendance: the team's call, else the join. */
export function attended(row: { status: string | null; joinedAt: Date | null }): boolean {
  if (row.status === 'ATTENDED') return true
  if (row.status === 'ABSENT') return false
  return !!row.joinedAt
}

/**
 * Bring the ledger to the target for this row (inside the caller's
 * transaction, with the row locked). Returns the change in points.
 */
async function reconcile(tx: Tx, eventId: string, userId: string, row: LockedRow, isAttended: boolean, rule: number): Promise<{ delta: number; seq: number }> {
  const { net, baseAward } = await netPoints(tx, eventId, userId)
  // Attended: what was originally paid for this session (or today's rule if
  // nothing was ever paid). Not attended: nothing.
  const target = isAttended ? (baseAward ?? rule) : 0
  const delta = target - net
  if (delta === 0) return { delta: 0, seq: row.adjustSeq }
  const base = baseKey(eventId, userId)
  if (delta > 0 && baseAward === null && !(await findKeyedTransaction(base, tx))) {
    await awardPoints({ tx, userId, points: delta, type: 'EARN_ENGAGEMENT', description: 'Joined a live session', idempotencyKey: base })
    return { delta, seq: row.adjustSeq }
  }
  const seq = row.adjustSeq + 1
  if (delta > 0) {
    await awardPoints({ tx, userId, points: delta, type: 'EARN_ENGAGEMENT', description: 'Live session attendance confirmed', idempotencyKey: `${base}:adj:${seq}` })
  } else {
    await spendPoints({ tx, userId, points: -delta, type: 'REVERSAL', description: 'Live session attendance corrected', idempotencyKey: `${EARN_REVERSAL_PREFIX}${base}:adj:${seq}` })
  }
  return { delta, seq }
}

/**
 * The member opened the Join link while the session was live. Records the
 * join (first time only) and pays attendance points unless the team has
 * marked them absent. Returns the points awarded now (0 on a repeat).
 */
export async function recordEventJoin(userId: string, eventId: string, now = new Date()): Promise<number> {
  const rule = await getEarningRule('vip.points.event')
  return prisma.$transaction(async (tx) => {
    const row = await lockRow(tx, eventId, userId)
    if (!row.joinedAt) {
      await tx.vipEventAttendance.update({ where: { id: row.id }, data: { joinedAt: now } })
      row.joinedAt = now
    }
    if (row.status === 'ABSENT' || rule <= 0) return 0
    const r = await reconcile(tx, eventId, userId, row, attended(row), rule)
    if (r.seq !== row.adjustSeq) await tx.vipEventAttendance.update({ where: { id: row.id }, data: { adjustSeq: r.seq } })
    return Math.max(0, r.delta)
  })
}

export type MarkResult =
  | { ok: true; status: AttendanceStatus | null; attended: boolean; pointsDelta: number }
  | { ok: false; status: number; error: string }

/**
 * The team marks a member attended / absent (or back to "not reviewed",
 * status null). Points follow; idempotent.
 */
export async function markAttendance(args: { eventId: string; userId: string; status: AttendanceStatus | null; actorId: string }): Promise<MarkResult> {
  const { eventId, userId, status, actorId } = args
  const event = await prisma.vipEvent.findUnique({ where: { id: eventId }, select: { id: true, startsAt: true } })
  if (!event) return { ok: false, status: 404, error: 'Event not found' }
  if (event.startsAt.getTime() - 15 * 60e3 > Date.now()) return { ok: false, status: 409, error: 'Attendance can be marked once the session has started.' }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) return { ok: false, status: 404, error: 'Member not found' }
  const rule = await getEarningRule('vip.points.event')
  try {
    const out = await prisma.$transaction(async (tx) => {
      const row = await lockRow(tx, eventId, userId)
      const next = { ...row, status }
      const r = await reconcile(tx, eventId, userId, row, attended(next), rule)
      const changed = row.status !== status
      if (changed || r.seq !== row.adjustSeq) {
        await tx.vipEventAttendance.update({
          where: { id: row.id },
          data: { status, adjustSeq: r.seq, ...(changed ? { markedById: actorId, markedAt: new Date() } : {}) },
        })
      }
      return { changed, delta: r.delta, attended: attended(next) }
    })
    if (out.changed || out.delta !== 0) {
      await logAudit({
        userId: actorId,
        action: 'vip.event.attendance',
        entityType: 'VipEvent',
        entityId: eventId,
        metadata: { memberUserId: userId, status, pointsDelta: out.delta },
      })
    }
    return { ok: true, status, attended: out.attended, pointsDelta: out.delta }
  } catch (e) {
    if (e instanceof InsufficientPointsError) {
      return { ok: false, status: 409, error: 'This member has already spent those points, so they can’t be taken back. Nothing was changed.' }
    }
    throw e
  }
}

export interface RosterRow {
  userId: string
  name: string
  email: string
  avatarUrl: string | null
  rsvp: 'GOING' | 'WAITLIST' | null
  rsvpAt: string | null
  joinedAt: string | null
  status: AttendanceStatus | null
  markedAt: string | null
  attended: boolean
  points: number
}

/** Everyone who RSVP'd or joined, with their attendance and the points it paid. Three queries. */
export async function eventRoster(eventId: string): Promise<RosterRow[]> {
  const [rsvps, att, ledger] = await Promise.all([
    prisma.vipEventRsvp.findMany({ where: { eventId }, select: { userId: true, status: true, createdAt: true }, take: 5000 }),
    prisma.vipEventAttendance.findMany({ where: { eventId }, take: 5000 }),
    prisma.loyaltyTransaction.findMany({
      where: { OR: [{ idempotencyKey: { startsWith: `event:${eventId}:` } }, { idempotencyKey: { startsWith: `${EARN_REVERSAL_PREFIX}event:${eventId}:` } }] },
      select: { idempotencyKey: true, points: true },
    }),
  ])
  const ids = [...new Set([...rsvps.map((r) => r.userId), ...att.map((a) => a.userId)])]
  const users = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, email: true, username: true, vipProfile: { select: { displayName: true, avatarUrl: true } } },
      })
    : []
  const pts = new Map<string, number>()
  const prefix = `event:${eventId}:`
  for (const t of ledger) {
    const k = (t.idempotencyKey ?? '').replace(EARN_REVERSAL_PREFIX, '')
    if (!k.startsWith(prefix)) continue
    const uid = k.slice(prefix.length).split(':')[0]
    pts.set(uid, (pts.get(uid) ?? 0) + t.points)
  }
  const byUser = new Map(users.map((u) => [u.id, u]))
  const rsvpBy = new Map(rsvps.map((r) => [r.userId, r]))
  const attBy = new Map(att.map((a) => [a.userId, a]))
  const rows: RosterRow[] = ids.map((id) => {
    const u = byUser.get(id)
    const r = rsvpBy.get(id)
    const a = attBy.get(id)
    const status = a?.status === 'ATTENDED' || a?.status === 'ABSENT' ? a.status : null
    return {
      userId: id,
      name: u?.vipProfile?.displayName || u?.name || u?.username || 'Member',
      email: u?.email ?? '',
      avatarUrl: u?.vipProfile?.avatarUrl ?? null,
      rsvp: r ? (r.status === 'WAITLIST' ? 'WAITLIST' : 'GOING') : null,
      rsvpAt: r?.createdAt.toISOString() ?? null,
      joinedAt: a?.joinedAt?.toISOString() ?? null,
      status,
      markedAt: a?.markedAt?.toISOString() ?? null,
      attended: a ? attended(a) : false,
      points: pts.get(id) ?? 0,
    }
  })
  const rank = (r: RosterRow) => (r.attended ? 0 : r.rsvp === 'GOING' ? 1 : r.rsvp === 'WAITLIST' ? 2 : 3)
  return rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}
