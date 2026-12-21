import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { purgeProductCache } from '@/lib/cloudflare-purge'
import { zodMessage } from '@/lib/zod-message'
import { syncProductInventory, hasVariants } from '@/lib/product-stock'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { recordPriceChanges, syncProductPrice } from '@/lib/product-price'
import { recordStockMovement } from '@/lib/stock-ledger'

const schema = z.object({
  name: z.string().min(1).max(200),
  sku: z.string().optional().nullable(),
  price: z.number().int().min(1, 'The price must be above $0'),
  inventory: z.number().int().min(0).default(0),
  shipNote: z.string().max(200).nullable().optional(),
})

async function guard() {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') return null
  return session
}

export const dynamic = 'force-dynamic'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await guard()))
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const variants = await prisma.productVariant.findMany({
    where: { productId: id },
    orderBy: [{ price: 'asc' }, { name: 'asc' }],
  })
  return NextResponse.json(variants)
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await guard()
  if (!session)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  try {
    const data = schema.parse(await req.json())
    const actor = { userId: session.user.id, userEmail: session.user.email }
    const variant = await prisma.$transaction(async (tx) => {
      const v = await tx.productVariant.create({
        data: {
          productId: id,
          name: data.name,
          sku: data.sku || undefined,
          price: data.price,
          inventory: data.inventory,
          shipNote: data.shipNote?.trim() || null,
        },
      })
      await recordPriceChanges(tx, [{ productId: id, variantId: v.id, field: 'price', from: null, to: v.price }], actor, 'admin/products size added')
      await syncProductPrice(id, tx, actor)
      // Opening stock goes on the ledger like any other change (lib/stock-ledger).
      if (v.inventory !== 0) {
        await recordStockMovement(
          { productId: id, variantId: v.id, variantName: v.name, delta: v.inventory, resultingLevel: v.inventory, reason: 'ADJUSTMENT', note: 'Opening stock (size added)', actor: { id: actor.userId, email: actor.userEmail } },
          tx,
        )
      }
      return v
    })
    // Keep the derived product total in step — see src/lib/product-stock.ts
    await syncProductInventory(id)
    // Variant prices are what checkout charges — audit them like product edits
    // and refresh the storefront cache.
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'product.variant.create',
      entityType: 'Product',
      entityId: id,
      metadata: { variantId: variant.id, name: variant.name, price: variant.price, inventory: variant.inventory },
    })
    void purgeSlug(id)
    revalidateCatalog() // store pages read cached catalogue data
    return NextResponse.json(variant, { status: 201 })
  } catch (error) {
    revalidateCatalog() // a failure may follow a write that did land
    if (error instanceof z.ZodError)
      return NextResponse.json({ error: zodMessage(error) }, { status: 400 })
    console.error('Variant create error:', error)
    return NextResponse.json({ error: 'Failed to create' }, { status: 500 })
  }
}

async function purgeSlug(productId: string) {
  const p = await prisma.product.findUnique({ where: { id: productId }, select: { slug: true } })
  if (p) await purgeProductCache({ slug: p.slug }).catch((err) => console.error('[variants] purge failed:', err))
}
