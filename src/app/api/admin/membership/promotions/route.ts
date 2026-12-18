import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { AdjustmentError } from '@/lib/admin/account-adjust'
import { createPromotion, promotionSchema } from '@/lib/admin/promotions-admin'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'

/** GET — every promotion, newest first. */
export async function GET() {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const promotions = await prisma.promotion.findMany({ include: { items: true }, orderBy: [{ createdAt: 'desc' }] })
  return NextResponse.json({ promotions }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST — create a promotion. */
export async function POST(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = promotionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  try {
    const promotion = await createPromotion(parsed.data, admin.id)
    await logAudit({ userId: admin.id, userEmail: admin.email, action: 'promotion.create', entityType: 'Promotion', entityId: promotion.id, metadata: parsed.data })
    return NextResponse.json({ promotion }, { status: 201 })
  } catch (e) {
    if (e instanceof AdjustmentError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
}
