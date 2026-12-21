import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { ReturnError, actOnReturn } from '@/lib/returns'

export const dynamic = 'force-dynamic'

const schema = z.object({
  action: z.enum(['approve', 'reject', 'receive', 'refunded', 'close']),
  adminNote: z.string().max(2000).optional().nullable(),
  restock: z.boolean().optional(),
})

/** PATCH { action, adminNote?, restock? } — move a return request along (owner only). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Send { action: approve | reject | receive | refunded | close }' }, { status: 400 })
  try {
    const res = await actOnReturn(id, parsed.data.action, admin, { adminNote: parsed.data.adminNote, restock: parsed.data.restock })
    return NextResponse.json(res)
  } catch (err) {
    if (err instanceof ReturnError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[admin/returns] action failed:', err)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }
}
