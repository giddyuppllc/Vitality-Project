import { randomBytes } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import type { VipViewer } from '@/lib/vip/access'
import { slugify } from '@/lib/utils'
import { getCoachingSettings, programEligible } from './settings'
import { memberSummaries, type CoachingResult } from './bookings'
import { notifyIntake, notifyPlanReady } from './notices'

/**
 * Custom remote training programs ("Foundations & custom remote training
 * program", Vital Plus and up by default — /admin/vip/coaching/settings).
 *
 *   1. The member sends a training intake (goals, experience, equipment,
 *      days a week, limitations in their own words — wellness, not medical).
 *   2. The team works the intake queue (NEW → IN_PROGRESS → DELIVERED) and
 *      builds a program for that one member: blank, or a copy of an existing
 *      program, in the normal program builder.
 *   3. "Deliver" publishes it; only the assignee sees it (lib/vip/coaching/
 *      visibility.ts), on My plan and in their Programs, and it runs on the
 *      normal enrolment + workout logging.
 */

export type IntakeStatus = 'NEW' | 'IN_PROGRESS' | 'DELIVERED' | 'CLOSED'
export const INTAKE_STATUSES: IntakeStatus[] = ['NEW', 'IN_PROGRESS', 'DELIVERED', 'CLOSED']
export const OPEN_INTAKE: IntakeStatus[] = ['NEW', 'IN_PROGRESS']
export const EXPERIENCE_OPTIONS = ['New to training', 'Some experience (under a year)', 'Regular training (1–3 years)', 'Experienced (3+ years)'] as const

const fail = (status: number, error: string) => ({ ok: false as const, status, error })
const clean = (s: string | null | undefined, max: number) => {
  const t = (s ?? '').replace(/\r\n/g, '\n').trim()
  return t ? t.slice(0, max) : null
}
const asIntake = (s: string): IntakeStatus => (INTAKE_STATUSES.includes(s as IntakeStatus) ? (s as IntakeStatus) : 'NEW')

// ─── Member: intake ──────────────────────────────────────────────────────────

export interface IntakeInput {
  goals: string
  experience: string
  equipment: string
  daysPerWeek: number
  sessionMinutes?: number | null
  limitations?: string | null
  notes?: string | null
}

export async function programAccess(viewer: Pick<VipViewer, 'accessTier' | 'isAdmin'>) {
  const settings = await getCoachingSettings()
  return { settings, eligible: programEligible(settings, viewer.accessTier, viewer.isAdmin) }
}

export async function listMemberIntakes(userId: string) {
  const rows = await prisma.vipCoachingIntake.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 })
  return rows.map((r) => ({ ...r, status: asIntake(r.status) }))
}

/** Send (or, while the team has not started, update) the member's training intake. */
export async function submitIntake(viewer: VipViewer, input: IntakeInput): Promise<CoachingResult<{ id: string; updated: boolean }>> {
  const { eligible } = await programAccess(viewer)
  if (!eligible) return fail(403, 'Custom training programs open at a higher membership level.')
  const goals = clean(input.goals, 2000)
  const equipment = clean(input.equipment, 1000)
  const experience = clean(input.experience, 80)
  if (!goals || goals.length < 10) return fail(400, 'Tell the team about your goals in a sentence or two.')
  if (!equipment) return fail(400, 'Tell the team what equipment you can use (or “none”).')
  if (!experience) return fail(400, 'Pick your training experience.')
  const days = Math.round(input.daysPerWeek)
  if (!(days >= 1 && days <= 7)) return fail(400, 'Pick how many days a week you can train (1–7).')
  const minutes = input.sessionMinutes == null ? null : Math.round(input.sessionMinutes)
  if (minutes !== null && !(minutes >= 10 && minutes <= 240)) return fail(400, 'Session length should be between 10 and 240 minutes.')
  const data = {
    goals,
    equipment,
    experience,
    daysPerWeek: days,
    sessionMinutes: minutes,
    limitations: clean(input.limitations, 2000),
    notes: clean(input.notes, 2000),
    tier: viewer.accessTier,
  }
  const open = await prisma.vipCoachingIntake.findFirst({ where: { userId: viewer.userId, status: { in: OPEN_INTAKE } }, orderBy: { createdAt: 'desc' } })
  if (open && open.status === 'IN_PROGRESS') return fail(409, 'The team is already building your program from your intake. Write to them if something changed.')
  const row = open ? await prisma.vipCoachingIntake.update({ where: { id: open.id }, data }) : await prisma.vipCoachingIntake.create({ data: { ...data, userId: viewer.userId } })
  void notifyIntake(row.id, !open).catch((err) => console.error('[vip/coaching] intake notice failed:', err))
  return { ok: true, id: row.id, updated: !!open }
}

/** "My plan": the member's assigned programs (published ones only), newest first, with the team's note. */
export async function listMyPlan(userId: string) {
  const assignments = await prisma.vipProgramAssignment.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })
  if (assignments.length === 0) return []
  const programs = await prisma.vipProgram.findMany({ where: { id: { in: assignments.map((a) => a.programId) }, published: true }, select: { id: true, slug: true, title: true, summary: true } })
  const by = new Map(programs.map((p) => [p.id, p]))
  return assignments.flatMap((a) => {
    const p = by.get(a.programId)
    return p ? [{ ...p, note: a.note, assignedAt: a.createdAt.toISOString() }] : []
  })
}

// ─── The team: intake queue ──────────────────────────────────────────────────

export async function listIntakes(status: IntakeStatus | 'OPEN' | 'ALL' = 'OPEN') {
  const where: Prisma.VipCoachingIntakeWhereInput = status === 'ALL' ? {} : status === 'OPEN' ? { status: { in: OPEN_INTAKE } } : { status }
  const rows = await prisma.vipCoachingIntake.findMany({ where, orderBy: { createdAt: status === 'OPEN' || status === 'NEW' ? 'asc' : 'desc' }, take: 300 })
  const members = await memberSummaries(rows.map((r) => r.userId))
  return rows.map((r) => ({ ...r, status: asIntake(r.status), member: members.get(r.userId) ?? { id: r.userId, displayName: 'Former member', email: '', tier: 'NONE' } }))
}

export async function getIntake(id: string) {
  const i = await prisma.vipCoachingIntake.findUnique({ where: { id } })
  if (!i) return null
  const [members, plans, earlier] = await Promise.all([
    memberSummaries([i.userId]),
    memberPlans(i.userId),
    prisma.vipCoachingIntake.findMany({ where: { userId: i.userId, id: { not: i.id } }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, status: true, createdAt: true } }),
  ])
  return { intake: { ...i, status: asIntake(i.status) }, member: members.get(i.userId) ?? { id: i.userId, displayName: 'Former member', email: '', tier: 'NONE' }, plans, earlier }
}

/** Every private program assigned to a member (drafts included), for the team. */
export async function memberPlans(userId: string) {
  const assignments = await prisma.vipProgramAssignment.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })
  const programs = await prisma.vipProgram.findMany({
    where: { id: { in: assignments.map((a) => a.programId) } },
    select: { id: true, slug: true, title: true, published: true, weeks: { select: { _count: { select: { days: true } } } } },
  })
  const by = new Map(programs.map((p) => [p.id, p]))
  return assignments.flatMap((a) => {
    const p = by.get(a.programId)
    return p ? [{ assignmentId: a.id, programId: p.id, slug: p.slug, title: p.title, published: p.published, days: p.weeks.reduce((n, w) => n + w._count.days, 0), note: a.note, intakeId: a.intakeId }] : []
  })
}

/** Assignee names per private program (admin program list). */
export async function assigneesByProgram(): Promise<Map<string, string[]>> {
  const rows = await prisma.vipProgramAssignment.findMany({ select: { programId: true, userId: true } })
  const members = await memberSummaries(rows.map((r) => r.userId))
  const out = new Map<string, string[]>()
  for (const r of rows) out.set(r.programId, [...(out.get(r.programId) ?? []), members.get(r.userId)?.displayName ?? 'Former member'])
  return out
}

export async function setIntakeStatus(adminId: string, id: string, status: IntakeStatus, teamNotes?: string | null): Promise<CoachingResult> {
  const i = await prisma.vipCoachingIntake.findUnique({ where: { id } })
  if (!i) return fail(404, 'Not found')
  await prisma.vipCoachingIntake.update({
    where: { id },
    data: {
      status,
      deliveredAt: status === 'DELIVERED' ? (i.deliveredAt ?? new Date()) : null,
      ...(teamNotes !== undefined ? { teamNotes: clean(teamNotes, 8000) } : {}),
    },
  })
  await logAudit({ userId: adminId, action: 'vip.coaching.intake.update', entityType: 'VipCoachingIntake', entityId: id, metadata: { from: i.status, to: status, memberUserId: i.userId } })
  return { ok: true }
}

// ─── The team: build + deliver ───────────────────────────────────────────────

const PROGRAM_COPY = {
  weeks: { include: { days: { include: { workouts: { include: { prescriptions: true } } } } } },
} satisfies Prisma.VipProgramInclude

async function uniqueSlug(base: string): Promise<string> {
  const root = (slugify(base).replace(/^-+|-+$/g, '') || 'program').slice(0, 60)
  for (let i = 0; i < 5; i++) {
    const slug = `${root}-${randomBytes(3).toString('hex')}`
    if (!(await prisma.vipProgram.findUnique({ where: { slug }, select: { id: true } }))) return slug
  }
  return `${root}-${Date.now().toString(36)}`
}

/**
 * A new private program for one member: blank, or a full copy of
 * `sourceProgramId` (weeks, days, workouts, prescriptions). Starts as a
 * draft; the team edits it in the program builder and delivers it.
 */
export async function createPlan(
  adminId: string,
  input: { userId: string; title?: string | null; sourceProgramId?: string | null; intakeId?: string | null; note?: string | null },
): Promise<CoachingResult<{ programId: string }>> {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } })
  if (!user) return fail(404, 'Member not found')
  if (input.intakeId) {
    const intake = await prisma.vipCoachingIntake.findUnique({ where: { id: input.intakeId }, select: { userId: true } })
    if (!intake || intake.userId !== user.id) return fail(400, 'That intake belongs to another member.')
  }
  const src = input.sourceProgramId ? await prisma.vipProgram.findUnique({ where: { id: input.sourceProgramId }, include: PROGRAM_COPY }) : null
  if (input.sourceProgramId && !src) return fail(404, 'Program to copy not found')
  const title = clean(input.title, 160) || src?.title || 'Custom training program'
  const slug = await uniqueSlug(title)
  const program = await prisma.$transaction(async (tx) => {
    const p = await tx.vipProgram.create({
      data: {
        title,
        slug,
        summary: src?.summary ?? null,
        description: src?.description ?? '',
        coverImage: src?.coverImage ?? null,
        level: src?.level ?? null,
        // The assignment is the gate; the level stays open so a member's own plan is never locked.
        minTier: 'CLUB',
        published: false,
        sortOrder: 0,
        weeks: src
          ? {
              create: src.weeks.map((w) => ({
                weekNumber: w.weekNumber,
                title: w.title,
                notes: w.notes,
                days: {
                  create: w.days.map((d) => ({
                    dayNumber: d.dayNumber,
                    title: d.title,
                    notes: d.notes,
                    isRest: d.isRest,
                    workouts: {
                      create: d.workouts.map((wo) => ({
                        title: wo.title,
                        notes: wo.notes,
                        sortOrder: wo.sortOrder,
                        prescriptions: {
                          create: wo.prescriptions.map((pr) => ({
                            exerciseId: pr.exerciseId,
                            sortOrder: pr.sortOrder,
                            sets: pr.sets,
                            reps: pr.reps,
                            durationSec: pr.durationSec,
                            restSec: pr.restSec,
                            notes: pr.notes,
                          })),
                        },
                      })),
                    },
                  })),
                },
              })),
            }
          : undefined,
      },
    })
    await tx.vipProgramAssignment.create({ data: { programId: p.id, userId: user.id, intakeId: input.intakeId ?? null, note: clean(input.note, 2000), createdBy: adminId } })
    if (input.intakeId) await tx.vipCoachingIntake.updateMany({ where: { id: input.intakeId, status: 'NEW' }, data: { status: 'IN_PROGRESS' } })
    return p
  })
  await logAudit({ userId: adminId, action: 'vip.coaching.plan.create', entityType: 'VipProgram', entityId: program.id, metadata: { memberUserId: user.id, copiedFrom: src?.id ?? null, intakeId: input.intakeId ?? null } })
  return { ok: true, programId: program.id }
}

/** Publish a private program for its member(s), close the linked intake(s) as delivered, and tell them. */
export async function deliverPlan(adminId: string, programId: string): Promise<CoachingResult> {
  const assignments = await prisma.vipProgramAssignment.findMany({ where: { programId } })
  if (assignments.length === 0) return fail(400, 'This program is not assigned to anyone.')
  const program = await prisma.vipProgram.findUnique({ where: { id: programId }, include: { weeks: { select: { _count: { select: { days: true } } } } } })
  if (!program) return fail(404, 'Program not found')
  if (program.weeks.reduce((n, w) => n + w._count.days, 0) === 0) return fail(409, 'Add at least one day to the program before delivering it.')
  const now = new Date()
  await prisma.vipProgram.update({ where: { id: programId }, data: { published: true } })
  const intakeIds = assignments.map((a) => a.intakeId).filter((x): x is string => !!x)
  if (intakeIds.length) await prisma.vipCoachingIntake.updateMany({ where: { id: { in: intakeIds } }, data: { status: 'DELIVERED', deliveredAt: now } })
  await logAudit({ userId: adminId, action: 'vip.coaching.plan.deliver', entityType: 'VipProgram', entityId: programId, metadata: { members: assignments.map((a) => a.userId) } })
  for (const a of assignments) await notifyPlanReady(a.userId, program)
  return { ok: true }
}

/** Give an already-private program to another member too (a public program must be copied instead). */
export async function addAssignee(adminId: string, programId: string, userId: string, note?: string | null): Promise<CoachingResult> {
  const existing = await prisma.vipProgramAssignment.count({ where: { programId } })
  if (existing === 0) return fail(409, 'That program is public. Make a copy for the member instead, so the public program stays open to everyone.')
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) return fail(404, 'Member not found')
  await prisma.vipProgramAssignment.upsert({
    where: { programId_userId: { programId, userId } },
    update: { note: clean(note, 2000) },
    create: { programId, userId, note: clean(note, 2000), createdBy: adminId },
  })
  await logAudit({ userId: adminId, action: 'vip.coaching.plan.assign', entityType: 'VipProgram', entityId: programId, metadata: { memberUserId: userId } })
  return { ok: true }
}

/**
 * Take a private program away from a member. The last assignee cannot be
 * removed (the program would become public) — delete the program instead.
 */
export async function removeAssignee(adminId: string, programId: string, userId: string): Promise<CoachingResult> {
  const rows = await prisma.vipProgramAssignment.findMany({ where: { programId } })
  if (!rows.some((r) => r.userId === userId)) return fail(404, 'Not assigned')
  if (rows.length === 1) return fail(409, 'This is the only member on this program. Delete the program instead, so it never becomes public.')
  await prisma.vipProgramAssignment.delete({ where: { programId_userId: { programId, userId } } })
  await logAudit({ userId: adminId, action: 'vip.coaching.plan.unassign', entityType: 'VipProgram', entityId: programId, metadata: { memberUserId: userId } })
  return { ok: true }
}

export async function saveAssignmentNote(adminId: string, programId: string, userId: string, note: string | null): Promise<CoachingResult> {
  const { count } = await prisma.vipProgramAssignment.updateMany({ where: { programId, userId }, data: { note: clean(note, 2000) } })
  if (!count) return fail(404, 'Not assigned')
  await logAudit({ userId: adminId, action: 'vip.coaching.plan.note', entityType: 'VipProgram', entityId: programId, metadata: { memberUserId: userId } })
  return { ok: true }
}

/** Delete a private program with its assignments (public programs are deleted from the builder). */
export async function deletePlan(adminId: string, programId: string): Promise<CoachingResult> {
  const n = await prisma.vipProgramAssignment.count({ where: { programId } })
  if (n === 0) return fail(409, 'That is a public program. Delete it from the program builder.')
  await prisma.$transaction([prisma.vipProgram.deleteMany({ where: { id: programId } }), prisma.vipProgramAssignment.deleteMany({ where: { programId } })])
  await logAudit({ userId: adminId, action: 'vip.coaching.plan.delete', entityType: 'VipProgram', entityId: programId })
  return { ok: true }
}
