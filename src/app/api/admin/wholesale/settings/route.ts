import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { WHOLESALE_MIN_SETTING, getWholesaleMinOrderCents } from '@/lib/wholesale'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'

const schema = z.object({
  // Whole cents, $0 – $1,000,000.
  minOrderCents: z.number().int().min(0).max(100_000_000),
})

/** Admin: the wholesale order minimum (site_settings `wholesale.minOrderCents`). */
export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })

  const before = await getWholesaleMinOrderCents()
  const value = String(parsed.data.minOrderCents)
  await prisma.siteSetting.upsert({
    where: { key: WHOLESALE_MIN_SETTING },
    update: { value },
    create: { key: WHOLESALE_MIN_SETTING, value },
  })
  await logAudit({
    userId: session.user.id,
    userEmail: session.user.email,
    action: 'wholesale.settings',
    entityType: 'SiteSetting',
    entityId: WHOLESALE_MIN_SETTING,
    metadata: { minOrderCents: { from: before, to: parsed.data.minOrderCents } },
  })
  return NextResponse.json({ minOrderCents: parsed.data.minOrderCents })
}
