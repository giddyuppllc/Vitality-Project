import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { getAllStacks } from '@/lib/stacks'
import { sellableIndex, stackHiddenReason } from '@/lib/stack-availability'
import { StackInputError, createStack, stackInputSchema } from '@/lib/admin/stacks-admin'

export const dynamic = 'force-dynamic'

const readable = (issues: { path: PropertyKey[]; message: string }[]) => issues[0]?.message ?? 'Some fields are not valid.'

/** GET /api/admin/stacks — every stack with whether it is on the store and why not. */
export async function GET() {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const stacks = await getAllStacks()
  const sellable = await sellableIndex(stacks)
  return NextResponse.json(
    { stacks: stacks.map((s) => ({ ...s, hiddenReason: stackHiddenReason(s, sellable) })) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST /api/admin/stacks — create a stack. */
export async function POST(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = stackInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: readable(parsed.error.issues) }, { status: 400 })
  try {
    const created = await createStack(parsed.data)
    await logAudit({
      userId: admin.id,
      userEmail: admin.email,
      action: 'stack.create',
      entityType: 'Stack',
      entityId: created.id,
      metadata: { slug: created.slug, name: created.name, pricing: created.pricing, discountPct: created.discountPct, setPriceCents: created.setPriceCents, components: created.components.length },
    })
    return NextResponse.json({ stack: created }, { status: 201 })
  } catch (err) {
    if (err instanceof StackInputError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
}
