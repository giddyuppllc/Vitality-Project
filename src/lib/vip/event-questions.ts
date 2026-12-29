import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { TIER_RANK, tierAllows, type VipViewer } from './access'
import { eventKind } from './classroom'
import { notify } from './notification-center'

/**
 * Questions ahead of a live session (migration 021) — "bring your question to
 * the monthly Q&A". A member who can attend sends up to QUESTIONS_PER_MEMBER
 * questions before the session starts; only they and the team see them. The
 * team works through them on /admin/vip/events/[id] in level order (the
 * member's level when they asked, highest first), then oldest first, and
 * marks each answered (the member gets an in-app note) or hidden.
 *
 * Which sessions take questions: VipEvent.questionsEnabled, or when that is
 * null, the type — Live Q&A and Office hours do, the rest don't.
 */

export const QUESTION_MAX = 600
export const QUESTIONS_PER_MEMBER = 3
export type QuestionStatus = 'OPEN' | 'ANSWERED' | 'HIDDEN'

export function takesQuestions(e: { questionsEnabled: boolean | null; kind: string | null }): boolean {
  if (e.questionsEnabled !== null && e.questionsEnabled !== undefined) return e.questionsEnabled
  const k = eventKind(e.kind)
  return k === 'AMA' || k === 'OFFICE_HOURS'
}

/** Questions are accepted until the session starts. */
export function questionsOpenNow(e: { questionsEnabled: boolean | null; kind: string | null; startsAt: Date }, now = new Date()): boolean {
  return takesQuestions(e) && e.startsAt > now
}

export interface MyQuestion {
  id: string
  body: string
  status: QuestionStatus
  createdAt: string
}

const statusOf = (s: string): QuestionStatus => (s === 'ANSWERED' || s === 'HIDDEN' ? s : 'OPEN')

/** The viewer's own questions, per event id. */
export async function myQuestions(userId: string, eventIds: string[]): Promise<Map<string, MyQuestion[]>> {
  const out = new Map<string, MyQuestion[]>()
  if (!eventIds.length) return out
  const rows = await prisma.vipEventQuestion.findMany({
    where: { userId, eventId: { in: eventIds } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, eventId: true, body: true, status: true, createdAt: true },
  })
  for (const r of rows) {
    out.set(r.eventId, [...(out.get(r.eventId) ?? []), { id: r.id, body: r.body, status: statusOf(r.status), createdAt: r.createdAt.toISOString() }])
  }
  return out
}

/** Which of these events take questions right now (event id → open). */
export async function questionWindows(eventIds: string[], now = new Date()): Promise<Set<string>> {
  if (!eventIds.length) return new Set()
  const rows = await prisma.vipEvent.findMany({ where: { id: { in: eventIds } }, select: { id: true, questionsEnabled: true, kind: true, startsAt: true } })
  return new Set(rows.filter((e) => questionsOpenNow(e, now)).map((e) => e.id))
}

type Result<T = unknown> = ({ ok: true } & T) | { ok: false; status: number; error: string }

export async function askQuestion(viewer: VipViewer, eventId: string, raw: string, now = new Date()): Promise<Result<{ question: MyQuestion }>> {
  const e = await prisma.vipEvent.findUnique({ where: { id: eventId }, select: { id: true, published: true, cancelledAt: true, minTier: true, questionsEnabled: true, kind: true, startsAt: true } })
  if (!e || !e.published || e.cancelledAt) return { ok: false, status: 404, error: 'Not found' }
  if (!tierAllows(viewer.accessTier, e.minTier)) return { ok: false, status: 403, error: 'tier_required' }
  if (!takesQuestions(e)) return { ok: false, status: 400, error: 'This session does not take questions ahead of time.' }
  if (e.startsAt <= now) return { ok: false, status: 409, error: 'The session has started — bring your question to the call.' }
  const body = raw.replace(/\r\n/g, '\n').trim()
  if (body.length < 5 || body.length > QUESTION_MAX) return { ok: false, status: 400, error: `Write your question in 5–${QUESTION_MAX} characters.` }
  const mine = await prisma.vipEventQuestion.count({ where: { eventId, userId: viewer.userId } })
  if (mine >= QUESTIONS_PER_MEMBER) return { ok: false, status: 409, error: `You can send up to ${QUESTIONS_PER_MEMBER} questions for one session.` }
  const tier: MembershipTier = viewer.isAdmin && viewer.tier === 'NONE' ? 'PREMIUM' : viewer.tier
  const q = await prisma.vipEventQuestion.create({ data: { eventId, userId: viewer.userId, body, tier }, select: { id: true, body: true, status: true, createdAt: true } })
  return { ok: true, question: { id: q.id, body: q.body, status: statusOf(q.status), createdAt: q.createdAt.toISOString() } }
}

/** A member withdraws one of their own questions while it is still open. */
export async function withdrawQuestion(userId: string, id: string): Promise<Result> {
  const r = await prisma.vipEventQuestion.deleteMany({ where: { id, userId, status: 'OPEN' } })
  return r.count ? { ok: true } : { ok: false, status: 404, error: 'Not found' }
}

export interface TeamQuestionRow {
  id: string
  body: string
  status: QuestionStatus
  tier: MembershipTier
  createdAt: string
  answeredAt: string | null
  member: { id: string; displayName: string; email: string }
}

/** Level-first order for the team: highest level, then oldest. Pure (tested). */
export function sortForTeam<T extends { tier: MembershipTier; createdAt: string; status: QuestionStatus }>(rows: T[]): T[] {
  const st = { OPEN: 0, ANSWERED: 1, HIDDEN: 2 } as const
  return [...rows].sort((a, b) => st[a.status] - st[b.status] || TIER_RANK[b.tier] - TIER_RANK[a.tier] || a.createdAt.localeCompare(b.createdAt))
}

export async function listQuestionsForTeam(eventId: string): Promise<TeamQuestionRow[]> {
  const rows = await prisma.vipEventQuestion.findMany({ where: { eventId }, take: 1000 })
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
    select: { id: true, email: true, name: true, username: true, vipProfile: { select: { displayName: true } } },
  })
  const by = new Map(users.map((u) => [u.id, u]))
  return sortForTeam(
    rows.map((r) => {
      const u = by.get(r.userId)
      return {
        id: r.id,
        body: r.body,
        status: statusOf(r.status),
        tier: r.tier,
        createdAt: r.createdAt.toISOString(),
        answeredAt: r.answeredAt?.toISOString() ?? null,
        member: { id: r.userId, displayName: u?.vipProfile?.displayName || u?.name || u?.username || 'Member', email: u?.email ?? '' },
      }
    }),
  )
}

export async function setQuestionStatus(adminId: string, eventId: string, id: string, status: QuestionStatus): Promise<Result> {
  const q = await prisma.vipEventQuestion.findUnique({ where: { id }, select: { id: true, eventId: true, userId: true, status: true, event: { select: { title: true } } } })
  if (!q || q.eventId !== eventId) return { ok: false, status: 404, error: 'Not found' }
  if (q.status === status) return { ok: true }
  await prisma.vipEventQuestion.update({ where: { id }, data: { status, answeredAt: status === 'ANSWERED' ? new Date() : null } })
  await logAudit({ userId: adminId, action: `vip.event.question.${status.toLowerCase()}`, entityType: 'VipEventQuestion', entityId: id, metadata: { eventId } })
  if (status === 'ANSWERED') {
    await notify({
      type: 'event.question_answered',
      userId: q.userId,
      scope: id,
      inApp: { title: `Your question was answered: ${q.event.title}`, body: 'The team covered it in the session.', href: `/events?event=${encodeURIComponent(eventId)}` },
    })
  }
  return { ok: true }
}
