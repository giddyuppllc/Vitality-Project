import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { PricingError, applyPricing, type PricingPatch } from '@/lib/admin/pricing-grid'
import { recordPriceChanges } from '@/lib/product-price'
import { revalidateCatalog } from '@/lib/catalog-cache'

export const dynamic = 'force-dynamic'

type Entry = { variantId: string | null; field: string; from: number | string | null; to: number | string | null; source: string }

const SIZE_FIELDS = ['price', 'memberPrice', 'supplierCost', 'marketMedian', 'wholesalePrice', 'supplierRef'] as const

/** Can this history line be put back with one click? */
function revertable(e: Entry): boolean {
  if (e.source === 'derived from sizes') return false // follows the sizes by itself
  if (e.field === 'comparePrice' || e.field === 'salePrice') return true
  if (!(SIZE_FIELDS as readonly string[]).includes(e.field)) return false
  if (e.field === 'price') return !!e.variantId && typeof e.from === 'number' && e.from > 0
  return !!e.variantId
}

/** GET — this product's price history, newest first (admin only). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const [rows, variants] = await Promise.all([
    prisma.auditLog.findMany({ where: { action: 'price.change', entityType: 'Product', entityId: id }, orderBy: { createdAt: 'desc' }, take: 200 }),
    prisma.productVariant.findMany({ where: { productId: id }, select: { id: true, name: true } }),
  ])
  const sizeName = new Map(variants.map((v) => [v.id, v.name]))
  const history = rows.map((r) => {
    const e = JSON.parse(r.metadata ?? '{}') as Entry
    return {
      id: r.id,
      at: r.createdAt.toISOString(),
      by: r.userEmail ?? 'system',
      size: e.variantId ? (sizeName.get(e.variantId) ?? 'deleted size') : null,
      ...e,
      revertable: revertable(e) && (!e.variantId || sizeName.has(e.variantId)),
    }
  })
  return NextResponse.json({ history }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST { entryId } — put one change back (audited; goes through the same save paths). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const parsed = z.object({ entryId: z.string().min(1) }).safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Which change?' }, { status: 400 })
  const row = await prisma.auditLog.findFirst({ where: { id: parsed.data.entryId, action: 'price.change', entityType: 'Product', entityId: id } })
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const e = JSON.parse(row.metadata ?? '{}') as Entry
  if (!revertable(e)) return NextResponse.json({ error: 'That change can’t be reverted directly.' }, { status: 400 })
  const actor = { userId: admin.id, userEmail: admin.email }
  try {
    if (e.field === 'comparePrice' || e.field === 'salePrice') {
      const field = e.field
      await prisma.$transaction(async (tx) => {
        const before = await tx.product.findUniqueOrThrow({ where: { id }, select: { comparePrice: true, salePrice: true } })
        await tx.product.update({ where: { id }, data: { [field]: e.from as number | null } })
        await recordPriceChanges(tx, [{ productId: id, variantId: null, field, from: before[field], to: e.from }], actor, 'revert')
      })
      revalidateCatalog()
    } else {
      const patch = { productId: id, variantId: e.variantId, [e.field]: e.from } as PricingPatch
      await applyPricing([patch], { actor, source: 'revert' })
    }
  } catch (err) {
    if (err instanceof PricingError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'price.revert', entityType: 'Product', entityId: id, metadata: { entryId: row.id, field: e.field, variantId: e.variantId, to: e.from } })
  return NextResponse.json({ ok: true })
}
