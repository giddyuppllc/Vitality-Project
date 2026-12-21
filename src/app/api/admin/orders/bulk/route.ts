import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { staffSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { PATCH as patchOrder } from '@/app/api/admin/orders/[id]/route'

export const dynamic = 'force-dynamic'

/**
 * POST { ids: string[], status } — move several orders to a fulfilment status
 * at once (Processing / Shipped / Delivered). Each order goes through the
 * single-order PATCH, so every rule still applies per order: customer status
 * emails (deduped per order), store-credit handling, per-order audit rows.
 *
 * Deliberately not offered in bulk: marking paid (money is confirmed one
 * order at a time), cancelling and refunding.
 */
const schema = z.object({
  ids: z.array(z.string().min(1).max(40)).min(1).max(100),
  status: z.enum(['PROCESSING', 'SHIPPED', 'DELIVERED']),
})

export async function POST(req: NextRequest) {
  // Fulfilment staff may do this too: the statuses are all shipping ones.
  const admin = await staffSession('orders.ship')
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Send { ids: [...] (1–100), status: PROCESSING | SHIPPED | DELIVERED }' }, { status: 400 })
  }
  const ids = [...new Set(parsed.data.ids)]
  const { status } = parsed.data

  const results: Array<{ id: string; ok: boolean; error?: string }> = []
  for (const id of ids) {
    const inner = new NextRequest(new URL(`/api/admin/orders/${id}`, req.url), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: req.headers.get('cookie') ?? '' },
      body: JSON.stringify({ status }),
    })
    const res = await patchOrder(inner, { params: Promise.resolve({ id }) })
    if (res.ok) results.push({ id, ok: true })
    else {
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      results.push({ id, ok: false, error: body?.error ?? `Failed (${res.status})` })
    }
  }

  const updated = results.filter((r) => r.ok).length
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: 'order.bulk_status',
    entityType: 'Order',
    metadata: { status, requested: ids.length, updated, failed: results.filter((r) => !r.ok).map((r) => r.id) },
  })
  return NextResponse.json({ status, updated, failed: ids.length - updated, results })
}
