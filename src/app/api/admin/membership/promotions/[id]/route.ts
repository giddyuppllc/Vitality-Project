import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { AdjustmentError } from '@/lib/admin/account-adjust'
import { promotionSchema, updatePromotion } from '@/lib/admin/promotions-admin'
import { invalidatePromotions } from '@/lib/promotions'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** PATCH — replace a promotion's settings (including the active toggle). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const before = await prisma.promotion.findUnique({ where: { id }, include: { items: true } })
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const parsed = promotionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  try {
    const promotion = await updatePromotion(id, parsed.data)
    await logAudit({ userId: admin.id, userEmail: admin.email, action: 'promotion.update', entityType: 'Promotion', entityId: id, metadata: { before, after: parsed.data } })
    return NextResponse.json({ promotion })
  } catch (e) {
    if (e instanceof AdjustmentError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
}

/** DELETE — remove a promotion (grants already made stay on the accounts). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const before = await prisma.promotion.findUnique({ where: { id }, include: { items: true } })
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await prisma.promotion.delete({ where: { id } })
  invalidatePromotions()
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'promotion.delete', entityType: 'Promotion', entityId: id, metadata: before })
  return NextResponse.json({ ok: true })
}
