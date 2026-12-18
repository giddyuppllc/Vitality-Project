import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { AdjustmentError, adjustmentSchema, applyAdjustment, idemKey } from '@/lib/admin/account-adjust'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'

const schema = z.object({ key: idemKey, adjustment: adjustmentSchema })

/**
 * POST { key, adjustment } — add/remove points, store credit, peptide
 * credits; change tier; comp/extend; add a note. Reason required, audited,
 * all-or-nothing; the same key twice changes nothing (duplicate: true).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  try {
    const r = await applyAdjustment({ userId: id, adminId: admin.id, adminEmail: admin.email, key: `one:${parsed.data.key}`, input: parsed.data.adjustment })
    return NextResponse.json(r)
  } catch (e) {
    if (e instanceof AdjustmentError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
}
