import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { setSubscriberSubscribed, subscriberStatus } from '@/lib/admin/newsletter-admin'

export const dynamic = 'force-dynamic'

const schema = z.object({ subscribed: z.boolean() })

/** PATCH { subscribed } — admin unsubscribe / resubscribe (audit-logged). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Send { subscribed: true | false }' }, { status: 400 })
  const { id } = await params
  const updated = await setSubscriberSubscribed(id, parsed.data.subscribed, admin)
  if (!updated) return NextResponse.json({ error: 'Subscriber not found' }, { status: 404 })
  return NextResponse.json({ id: updated.id, status: subscriberStatus(updated) })
}
