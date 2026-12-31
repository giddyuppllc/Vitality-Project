import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { cleanContent, contentBlock } from '@/lib/site-content-defs'
import { saveContent } from '@/lib/site-content'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** Trimmed copies for the audit trail (long text is cut, not dropped). */
function short(v: unknown): unknown {
  const s = JSON.stringify(v)
  return s && s.length > 400 ? `${s.slice(0, 400)}…` : v
}

async function write(id: string, input: unknown, admin: { id: string; email: string | null }, action: string) {
  const block = contentBlock(id)
  if (!block) return NextResponse.json({ error: 'No such page block' }, { status: 404 })
  const clean = cleanContent(block, input)
  if (!clean.ok) return NextResponse.json({ error: clean.error }, { status: 400 })
  const { before, after, changed } = await saveContent(id, clean.values)
  if (changed.length) {
    await logAudit({
      userId: admin.id,
      userEmail: admin.email,
      action,
      entityType: 'SiteContent',
      entityId: id,
      metadata: { changes: changed.map((k) => ({ field: k, from: short(before[k]), to: short(after[k]) })) },
    })
  }
  return NextResponse.json({ id, values: after, changed })
}

/** PUT /api/admin/content/[id] — save a block's fields (fields not sent keep their default). */
export async function PUT(req: NextRequest, { params }: Ctx) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const body = await req.json().catch(() => null)
  const values = body && typeof body === 'object' && 'values' in body ? (body as { values: unknown }).values : body
  return write(id, values, admin, 'content.update')
}

/** DELETE /api/admin/content/[id] — back to the shipped copy. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  return write(id, {}, admin, 'content.reset')
}
