import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { saveMemberOverride } from '@/lib/ai/allowance'
import { memberDetail } from '@/lib/ai/admin-data'
import { aiAdmin, aiJson, readJson } from '@/lib/ai/admin-api'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ userId: string }> }

/** GET — the member's allowance this month and any override. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  const { userId } = await params
  const d = await memberDetail(userId)
  if (!d) return aiJson({ error: 'Not found' }, 404)
  return aiJson(d)
}

/** PUT { customMonthly?: number|null, unlimited?: boolean, extraTokens?: number, addExtra?: number, note?: string } */
export async function PUT(req: NextRequest, { params }: Ctx) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  const { userId } = await params
  if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) return aiJson({ error: 'Not found' }, 404)
  const body = await readJson(req)
  if (!body) return aiJson({ error: 'Invalid request' }, 400)
  const r = await saveMemberOverride(userId, body, gate.admin.id)
  if (!r.ok) return aiJson({ error: r.error }, 400)
  await logAudit({ userId: gate.admin.id, userEmail: gate.admin.email, action: 'ai.allowance.member', entityType: 'User', entityId: userId, metadata: r.saved })
  return aiJson(await memberDetail(userId))
}

/** DELETE — remove the override (back to the tier allowance). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  const { userId } = await params
  const r = await prisma.aiMemberAllowance.deleteMany({ where: { userId } })
  if (r.count) await logAudit({ userId: gate.admin.id, userEmail: gate.admin.email, action: 'ai.allowance.member_cleared', entityType: 'User', entityId: userId })
  const d = await memberDetail(userId)
  if (!d) return aiJson({ error: 'Not found' }, 404)
  return aiJson(d)
}
