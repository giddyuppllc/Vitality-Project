import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { PAID_TIERS } from '@/lib/membership-tiers'
import { promotionReach } from '@/lib/admin/promotions-admin'

export const dynamic = 'force-dynamic'

const schema = z.object({ audience: z.enum(['EVERYONE', 'MEMBERS', 'TIERS']), tiers: z.array(z.enum(PAID_TIERS)).default([]) })

/** POST { audience, tiers } — who a promotion would affect right now. */
export async function POST(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid audience' }, { status: 400 })
  return NextResponse.json(await promotionReach(parsed.data))
}
