import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { cleanSlots, emailCopyDef } from '@/lib/email-copy-defs'
import { saveEmailSlots } from '@/lib/email-copy'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const cut = (v: string) => (v.length > 300 ? `${v.slice(0, 300)}…` : v)

async function write(id: string, input: unknown, admin: { id: string; email: string | null }, action: string) {
  const def = emailCopyDef(id)
  if (!def) return NextResponse.json({ error: 'No such email' }, { status: 404 })
  const clean = cleanSlots(def, input)
  if (!clean.ok) return NextResponse.json({ error: clean.error }, { status: 400 })
  const { before, after, changed } = await saveEmailSlots(id, clean.slots)
  if (changed.length) {
    await logAudit({
      userId: admin.id,
      userEmail: admin.email,
      action,
      entityType: 'EmailCopy',
      entityId: id,
      metadata: { changes: changed.map((k) => ({ slot: k, from: cut(before[k]), to: cut(after[k]) })) },
    })
  }
  return NextResponse.json({ id, slots: after, changed })
}

/** PUT /api/admin/emails/[id] — save an email's wording ({ slots }). */
export async function PUT(req: NextRequest, { params }: Ctx) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const body = await req.json().catch(() => null)
  return write(id, body && typeof body === 'object' && 'slots' in body ? (body as { slots: unknown }).slots : body, admin, 'email.copy.update')
}

/** DELETE /api/admin/emails/[id] — back to the original wording. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  return write(id, {}, admin, 'email.copy.reset')
}
