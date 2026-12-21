import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'

/**
 * Staff roles (owner only).
 *
 * GET   — everyone with console access (ADMIN + FULFILMENT).
 * POST  { email, role: CUSTOMER | FULFILMENT | ADMIN } — give or take access.
 *       You can't change your own role, and the last ADMIN can't be demoted
 *       (both would lock the owner out). Every change is audit-logged. A
 *       changed role reaches the person's open session within minutes
 *       (lib/auth.ts re-reads it).
 */
const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  role: z.enum(['CUSTOMER', 'FULFILMENT', 'ADMIN']),
})

export async function GET() {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const staff = await prisma.user.findMany({
    where: { role: { in: ['ADMIN', 'FULFILMENT'] } },
    select: { id: true, email: true, name: true, role: true, createdAt: true },
    orderBy: [{ role: 'asc' }, { email: 'asc' }],
  })
  return NextResponse.json({ staff })
}

export async function POST(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Send { email, role: CUSTOMER | FULFILMENT | ADMIN }' }, { status: 400 })
  }
  const { email, role } = parsed.data

  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true, email: true, role: true },
  })
  if (!user) {
    return NextResponse.json(
      { error: 'No account with that email. Ask them to create a store account first, then add them here.' },
      { status: 404 },
    )
  }
  if (user.id === admin.id) {
    return NextResponse.json({ error: 'You can’t change your own role.' }, { status: 409 })
  }
  if (user.role === role) return NextResponse.json({ ok: true, unchanged: true, user })
  if (user.role === 'ADMIN') {
    const admins = await prisma.user.count({ where: { role: 'ADMIN' } })
    if (admins <= 1) return NextResponse.json({ error: 'That is the last admin — add another admin first.' }, { status: 409 })
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { role },
    select: { id: true, email: true, name: true, role: true },
  })
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: 'staff.role_change',
    entityType: 'User',
    entityId: user.id,
    metadata: { email: user.email, from: user.role, to: role },
  })
  return NextResponse.json({ ok: true, user: updated })
}
