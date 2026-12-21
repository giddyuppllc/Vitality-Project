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
import { recordStockMovement } from '@/lib/stock-ledger'
import { productPriceSyncOp, staleFields, staleMessage, syncProductPrice, type PriceChange } from '@/lib/product-price'

const patchSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  sku: z.string().optional().nullable(),
  // A size sells at its price; $0 would be refused at checkout, so refuse it here.
  price: z.number().int().min(1, 'The price must be above $0').optional(),
  inventory: z.number().int().min(0).optional(),
  /** Optional customer-facing shipping note for this size ('' clears it). */
  shipNote: z.string().max(200).nullable().optional(),
  /** Values the form showed for the fields it changed (stale-form guard). */
  expected: z.record(z.string(), z.unknown()).optional(),
})

async function guard() {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') return null
  return session
}

export async function PATCH(
  req: NextRequest,
  {
    params,
  }: { params: Promise<{ id: string; variantId: string }> },
) {
  const session = await guard()
  if (!session)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id, variantId } = await params
  try {
    const { expected, ...data } = patchSchema.parse(await req.json())
    // One read for everything (the product's sizes, in parallel with the
    // product), one batched transaction for every write. A size save used to
    // be ~12 sequential round trips (1.7–3.3 s against the live database).
    const [product, sizes] = await Promise.all([
      prisma.product.findUnique({ where: { id }, select: { slug: true, price: true, name: true } }),
      prisma.productVariant.findMany({ where: { productId: id } }),
    ])
    // The variant must belong to the product in the URL.
    const before = sizes.find((v) => v.id === variantId)
    if (!product || !before) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    // Another save (a second tab, the pricing sheet, a checkout taking stock)
    // since this form was opened: refuse rather than write stale values back.
    const stale = staleFields(before as unknown as Record<string, unknown>, expected)
    if (stale.length) return NextResponse.json({ error: staleMessage(stale), stale, current: before }, { status: 409 })
    const actor = { userId: session.user.id, userEmail: session.user.email }
    const write = { ...data, sku: data.sku === null ? null : data.sku, ...(data.shipNote !== undefined ? { shipNote: data.shipNote?.trim() || null } : {}) }
    // Product.price follows the sizes (the syncProductPrice rule), worked out
    // from the sizes just read; Product.inventory is recomputed in SQL inside
    // the same transaction so a checkout taking stock meanwhile is counted.
    const sync = data.price !== undefined ? productPriceSyncOp(id, product.price, sizes.map((v) => (v.id === variantId ? data.price! : v.price))) : null
    const priceChanges: PriceChange[] = []
    if (data.price !== undefined && data.price !== before.price)
      priceChanges.push({ productId: id, variantId, field: 'price', from: before.price, to: data.price, source: 'admin/products size edit' })
    if (sync) priceChanges.push(sync.change)
    const auditRow = (action: string, metadata: unknown) => ({ userId: actor.userId ?? undefined, userEmail: actor.userEmail ?? undefined, action, entityType: 'Product', entityId: id, metadata: JSON.stringify(metadata) })
    const [variant] = await prisma.$transaction([
      prisma.productVariant.update({ where: { id: variantId }, data: write }),
      ...(sync ? [sync.op] : []),
      ...(data.inventory !== undefined
        ? [prisma.$executeRaw`UPDATE products SET inventory = (SELECT COALESCE(SUM(GREATEST(inventory, 0)), 0) FROM product_variants WHERE "productId" = ${id}) WHERE id = ${id}`]
        : []),
      // A stock edit on the size goes on the stock ledger (lib/stock-ledger).
      ...(data.inventory !== undefined && data.inventory !== before.inventory
        ? [
            prisma.stockMovement.create({
              data: {
                productId: id,
                variantId,
                productName: product.name,
                variantName: data.name ?? before.name,
                delta: data.inventory - before.inventory,
                resultingLevel: data.inventory,
                reason: 'ADJUSTMENT',
                note: 'Stock set in the size editor',
                actorId: actor.userId ?? null,
                actorEmail: actor.userEmail ?? null,
              },
            }),
          ]
        : []),
      prisma.auditLog.createMany({
        data: [
          ...priceChanges.map((c) => auditRow('price.change', { variantId: c.variantId, field: c.field, from: c.from, to: c.to, source: c.source })),
          auditRow('product.variant.update', {
            variantId,
            changes: Object.fromEntries(Object.keys(write).map((k) => [k, { from: before[k as keyof typeof before], to: write[k as keyof typeof write] }])),
          }),
        ],
      }),
    ])
    void purgeProductCache({ slug: product.slug }).catch((err) => console.error('[variants] purge failed:', err))
    revalidateCatalog() // store pages read cached catalogue data
    return NextResponse.json(variant)

  } catch (error) {
    revalidateCatalog() // a failure may follow a write that did land
    if (error instanceof z.ZodError)
      return NextResponse.json({ error: zodMessage(error) }, { status: 400 })
    console.error('Variant update error:', error)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }
}

export async function DELETE(
  _req: NextRequest,
  {
    params,
  }: { params: Promise<{ id: string; variantId: string }> },
) {
  const session = await guard()
  if (!session)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id, variantId } = await params
  try {
    const before = await prisma.productVariant.findFirst({ where: { id: variantId, productId: id } })
    if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const remaining = await prisma.productVariant.count({ where: { productId: id } })
    // Every sellable product keeps at least one size — the size price is the
    // only price (lib/product-price).
    if (remaining <= 1) {
      return NextResponse.json({ error: 'A product needs at least one size. Add another size first, or archive the product.' }, { status: 400 })
    }
    await prisma.$transaction(async (tx) => {
      await tx.productVariant.delete({ where: { id: variantId } })
      await syncProductPrice(id, tx, { userId: session.user.id, userEmail: session.user.email })
      if (before.inventory !== 0) {
        await recordStockMovement(
          { productId: id, variantId, variantName: before.name, delta: -before.inventory, resultingLevel: 0, reason: 'ADJUSTMENT', note: 'Size deleted', actor: { id: session.user.id, email: session.user.email } },
          tx,
        )
      }
    })
    await syncProductInventory(id)
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'product.variant.delete',
      entityType: 'Product',
      entityId: id,
      metadata: { variantId, name: before.name, price: before.price, inventory: before.inventory },
    })
    void purgeSlug(id)
    revalidateCatalog() // store pages read cached catalogue data
    return NextResponse.json({ ok: true })
  } catch (error) {
    revalidateCatalog() // a failure may follow a write that did land
    console.error('Variant delete error:', error)
    return NextResponse.json({ error: 'Delete failed' }, { status: 500 })
  }
}

async function purgeSlug(productId: string) {
  const p = await prisma.product.findUnique({ where: { id: productId }, select: { slug: true } })
  if (p) await purgeProductCache({ slug: p.slug }).catch((err) => console.error('[variants] purge failed:', err))
}
