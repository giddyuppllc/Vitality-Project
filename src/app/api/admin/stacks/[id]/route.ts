import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { StackInputError, deleteStack, stackChanges, stackInputSchema, updateStack } from '@/lib/admin/stacks-admin'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Ctx) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const stack = await prisma.stack.findUnique({ where: { id }, include: { components: { orderBy: { position: 'asc' } } } })
  if (!stack) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ stack }, { headers: { 'Cache-Control': 'no-store' } })
}

/** PATCH — replace the stack (whole form). `expectedUpdatedAt` guards against a stale form. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const body = await req.json().catch(() => null)
  const parsed = stackInputSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Some fields are not valid.' }, { status: 400 })
  const expected = body && typeof body.expectedUpdatedAt === 'string' ? body.expectedUpdatedAt : null
  try {
    const res = await updateStack(id, parsed.data, expected)
    if (!res) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const changes = stackChanges(res.before, res.after)
    if (Object.keys(changes).length) {
      await logAudit({ userId: admin.id, userEmail: admin.email, action: 'stack.update', entityType: 'Stack', entityId: id, metadata: { slug: res.after.slug, changes } })
    }
    return NextResponse.json({ stack: res.after })
  } catch (err) {
    if (err instanceof StackInputError) return NextResponse.json({ error: err.message }, { status: err.message.includes('someone else') ? 409 : 400 })
    throw err
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const before = await deleteStack(id)
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: 'stack.delete',
    entityType: 'Stack',
    entityId: id,
    metadata: { slug: before.slug, name: before.name, pricing: before.pricing, components: before.components.map((c) => c.productId) },
  })
  return NextResponse.json({ ok: true })
}
