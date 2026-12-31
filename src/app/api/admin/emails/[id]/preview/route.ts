import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { cleanSlots, emailCopyDef } from '@/lib/email-copy-defs'
import { renderEmailPreview } from '@/lib/email-copy-preview'

export const dynamic = 'force-dynamic'

/**
 * POST /api/admin/emails/[id]/preview — render the real template with
 * labelled field names as values, using { slots } (unsaved edits) when sent.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const def = emailCopyDef(id)
  if (!def) return NextResponse.json({ error: 'No such email' }, { status: 404 })
  const body = (await req.json().catch(() => null)) as { slots?: unknown } | null
  let slots
  if (body?.slots !== undefined) {
    const clean = cleanSlots(def, body.slots)
    if (!clean.ok) return NextResponse.json({ error: clean.error }, { status: 400 })
    slots = clean.slots
  }
  const out = renderEmailPreview(id, slots)
  if (!out) return NextResponse.json({ error: 'This email has no preview' }, { status: 404 })
  return NextResponse.json(out)
}
