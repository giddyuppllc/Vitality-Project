import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { sendEmail } from '@/lib/email'
import { cleanSlots, emailCopyDef } from '@/lib/email-copy-defs'
import { renderEmailPreview } from '@/lib/email-copy-preview'

export const dynamic = 'force-dynamic'

const lastSent = new Map<string, number>()
const GAP_MS = 10_000

/**
 * POST /api/admin/emails/[id]/test — send the preview (labelled field names,
 * { slots } when sent) to the signed-in admin's OWN address. There is no way
 * to choose another recipient.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!admin.email) return NextResponse.json({ error: 'Your admin account has no email address.' }, { status: 400 })
  const { id } = await params
  const def = emailCopyDef(id)
  if (!def) return NextResponse.json({ error: 'No such email' }, { status: 404 })
  const last = lastSent.get(admin.id) ?? 0
  if (Date.now() - last < GAP_MS) return NextResponse.json({ error: 'Wait a few seconds between test emails.' }, { status: 429 })
  const body = (await req.json().catch(() => null)) as { slots?: unknown } | null
  let slots
  if (body?.slots !== undefined) {
    const clean = cleanSlots(def, body.slots)
    if (!clean.ok) return NextResponse.json({ error: clean.error }, { status: 400 })
    slots = clean.slots
  }
  const out = renderEmailPreview(id, slots)
  if (!out) return NextResponse.json({ error: 'This email has no preview' }, { status: 404 })
  lastSent.set(admin.id, Date.now())
  const sent = await sendEmail({
    to: admin.email,
    subject: `[Test] ${out.subject}`,
    html: out.html,
    text: out.text,
    tags: [{ name: 'type', value: 'admin_test' }],
  })
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'email.copy.test', entityType: 'EmailCopy', entityId: id, metadata: { ok: sent.success } })
  if (!sent.success) return NextResponse.json({ error: `Not sent: ${sent.error}` }, { status: 502 })
  return NextResponse.json({ ok: true, to: admin.email })
}
