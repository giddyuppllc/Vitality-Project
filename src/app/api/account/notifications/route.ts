import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { CUSTOMER_PREF_CATEGORIES, getNotificationDef, type CustomerPrefCategory } from '@/lib/notify/catalog'

export const dynamic = 'force-dynamic'

const CATEGORY_KEYS = Object.keys(CUSTOMER_PREF_CATEGORIES) as CustomerPrefCategory[]

const patchSchema = z
  .object({
    marketingEmail: z.boolean().optional(),
    category: z.enum(CATEGORY_KEYS as [CustomerPrefCategory, ...CustomerPrefCategory[]]).optional(),
    on: z.boolean().optional(),
  })
  .refine((v) => v.marketingEmail !== undefined || (v.category !== undefined && v.on !== undefined), {
    message: 'Nothing to change',
  })

async function load(userId: string) {
  const [prefs, history] = await Promise.all([
    prisma.communicationPreference.findUnique({ where: { userId } }),
    prisma.notificationLog.findMany({
      where: { userId, channel: 'EMAIL', status: 'SENT' },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, key: true, subject: true, createdAt: true },
    }),
  ])
  const optOuts = new Set(prefs?.emailOptOuts ?? [])
  return {
    marketingEmail: prefs?.marketingEmail ?? true,
    categories: CATEGORY_KEYS.map((k) => ({ key: k, ...CUSTOMER_PREF_CATEGORIES[k], on: !optOuts.has(k) })),
    // Only the customer's own messages; never owner alerts.
    history: history
      .filter((h) => {
        const def = getNotificationDef(h.key)
        return def && def.audience !== 'admin'
      })
      .map((h) => ({ id: h.id, subject: h.subject, sentAt: h.createdAt, kind: getNotificationDef(h.key)?.kind ?? 'transactional' })),
  }
}

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  return NextResponse.json(await load(session.user.id))
}

/** PATCH { marketingEmail: false } or { category: 'cart_reminders', on: false } */
export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const userId = session.user.id
  const { marketingEmail, category, on } = parsed.data

  const current = await prisma.communicationPreference.findUnique({ where: { userId } })
  const optOuts = new Set(current?.emailOptOuts ?? [])
  if (category && on !== undefined) {
    if (on) optOuts.delete(category)
    else optOuts.add(category)
  }
  const data = {
    ...(marketingEmail !== undefined ? { marketingEmail } : {}),
    emailOptOuts: [...optOuts],
  }
  await prisma.communicationPreference.upsert({
    where: { userId },
    update: data,
    create: { userId, transactionalEmail: true, marketingEmail: marketingEmail ?? true, emailOptOuts: data.emailOptOuts },
  })
  return NextResponse.json(await load(userId))
}
