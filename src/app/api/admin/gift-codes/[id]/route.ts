import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { voidGiftCode } from '@/lib/gift-codes'

export const dynamic = 'force-dynamic'

const schema = z.object({ action: z.literal('void') })

/** PATCH {action:'void'} — cancel an unused gift code. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  const { id } = await params
  const ok = await voidGiftCode(id, admin.id)
  if (!ok) return NextResponse.json({ error: 'This code was already used or voided.' }, { status: 409 })
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'gift_code.void', entityType: 'GiftCode', entityId: id })
  return NextResponse.json({ ok: true })
}
