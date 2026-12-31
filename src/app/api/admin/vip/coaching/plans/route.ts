import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { parseAdmin } from '@/lib/vip/fitness/admin-api'
import { INTAKE_STATUSES, addAssignee, createPlan, deletePlan, deliverPlan, removeAssignee, saveAssignmentNote, setIntakeStatus, type IntakeStatus } from '@/lib/vip/coaching/programs'

export const dynamic = 'force-dynamic'

const id = z.string().min(1).max(64)
const member = z.object({ userId: id.optional(), email: z.string().trim().email().max(200).optional() })

const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('intake.status'), id, status: z.enum(INTAKE_STATUSES as [IntakeStatus, ...IntakeStatus[]]), teamNotes: z.string().max(8000).nullish() }),
  member.extend({ op: z.literal('plan.create'), title: z.string().trim().max(160).nullish(), sourceProgramId: id.nullish(), intakeId: id.nullish(), note: z.string().max(2000).nullish() }),
  z.object({ op: z.literal('plan.deliver'), programId: id }),
  member.extend({ op: z.literal('plan.assign'), programId: id, note: z.string().max(2000).nullish() }),
  z.object({ op: z.literal('plan.unassign'), programId: id, userId: id }),
  z.object({ op: z.literal('plan.note'), programId: id, userId: id, note: z.string().max(2000).nullable() }),
  z.object({ op: z.literal('plan.delete'), programId: id }),
])

async function resolveMember(d: { userId?: string; email?: string }): Promise<string | null> {
  if (d.userId) return d.userId
  if (!d.email) return null
  const u = await prisma.user.findFirst({ where: { email: { equals: d.email, mode: 'insensitive' } }, select: { id: true } })
  return u?.id ?? null
}

/** POST /api/admin/vip/coaching/plans — the intake queue and custom (private) programs for one member. Audit-logged. */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  const a = gate.userId
  let r
  switch (d.op) {
    case 'intake.status':
      r = await setIntakeStatus(a, d.id, d.status, d.teamNotes)
      break
    case 'plan.create': {
      const userId = await resolveMember(d)
      if (!userId) return NextResponse.json({ error: 'No account with that email.' }, { status: 404 })
      r = await createPlan(a, { userId, title: d.title, sourceProgramId: d.sourceProgramId, intakeId: d.intakeId, note: d.note })
      break
    }
    case 'plan.deliver':
      r = await deliverPlan(a, d.programId)
      break
    case 'plan.assign': {
      const userId = await resolveMember(d)
      if (!userId) return NextResponse.json({ error: 'No account with that email.' }, { status: 404 })
      r = await addAssignee(a, d.programId, userId, d.note)
      break
    }
    case 'plan.unassign':
      r = await removeAssignee(a, d.programId, d.userId)
      break
    case 'plan.note':
      r = await saveAssignmentNote(a, d.programId, d.userId, d.note)
      break
    case 'plan.delete':
      r = await deletePlan(a, d.programId)
      break
  }
  return r.ok ? NextResponse.json(r, { status: d.op === 'plan.create' ? 201 : 200 }) : NextResponse.json({ error: r.error }, { status: r.status })
}
