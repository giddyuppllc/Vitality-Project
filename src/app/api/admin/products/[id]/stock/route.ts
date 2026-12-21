import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { zodMessage } from '@/lib/zod-message'
import { purgeProductCache } from '@/lib/cloudflare-purge'
import { adjustStock, MANUAL_STOCK_REASONS } from '@/lib/stock-ledger'

export const dynamic = 'force-dynamic'

/** GET — this product's stock history (latest 100) and who is waiting for a restock, per size. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const product = await prisma.product.findUnique({
    where: { id },
    select: { id: true, name: true, inventory: true, lowStockThreshold: true, variants: { select: { id: true, name: true, inventory: true }, orderBy: [{ price: 'asc' }, { name: 'asc' }] } },
  })
  if (!product) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const [movements, total, waiting] = await Promise.all([
    prisma.stockMovement.findMany({ where: { productId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }),
    prisma.stockMovement.count({ where: { productId: id } }),
    prisma.restockSignup.groupBy({ by: ['targetId'], where: { productId: id, notifiedAt: null, cancelledAt: null }, _count: { _all: true } }),
  ])
  const orderIds = [...new Set(movements.map((m) => m.orderId).filter((x): x is string => !!x))]
  const orders = orderIds.length ? await prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true } }) : []
  const num = new Map(orders.map((o) => [o.id, o.orderNumber]))
  return NextResponse.json({
    product,
    movements: movements.map((m) => ({ ...m, orderNumber: m.orderId ? num.get(m.orderId) ?? null : null })),
    total,
    waiting: Object.fromEntries(waiting.map((w) => [w.targetId, w._count._all])),
  })
}

const adjustSchema = z.object({
  variantId: z.string().min(1).nullable().optional(),
  delta: z.number().int().min(-100000).max(100000).refine((n) => n !== 0, 'Enter a number of units other than 0'),
  reason: z.enum(MANUAL_STOCK_REASONS),
  note: z.string().trim().min(1, 'Add a note saying why').max(500),
})

/** POST { variantId?, delta, reason, note } — admin "Adjust stock". */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  let body: z.infer<typeof adjustSchema>
  try {
    body = adjustSchema.parse(await req.json())
  } catch (err) {
    return NextResponse.json({ error: err instanceof z.ZodError ? zodMessage(err) : 'Invalid request' }, { status: 400 })
  }
  const res = await adjustStock({ productId: id, variantId: body.variantId ?? null, delta: body.delta, reason: body.reason, note: body.note, actor: admin })
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: 'stock.adjust',
    entityType: 'Product',
    entityId: id,
    metadata: { variantId: body.variantId ?? null, delta: body.delta, reason: body.reason, note: body.note, level: res.level, movementId: res.movementId },
  })
  const p = await prisma.product.findUnique({ where: { id }, select: { slug: true } })
  if (p) void purgeProductCache({ slug: p.slug }).catch((err) => console.error('[stock adjust] purge failed:', err))
  return NextResponse.json({ ok: true, level: res.level, movementId: res.movementId })
}
