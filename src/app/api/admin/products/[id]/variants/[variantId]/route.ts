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
import { recordPriceChanges, staleFields, staleMessage, syncProductPrice } from '@/lib/product-price'

const patchSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  sku: z.string().optional().nullable(),
  // A size sells at its price; $0 would be refused at checkout, so refuse it here.
  price: z.number().int().min(1, 'The price must be above $0').optional(),
  inventory: z.number().int().min(0).optional(),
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
    // The variant must belong to the product in the URL (the stock re-sync
    // below runs on that product).
    const before = await prisma.productVariant.findFirst({ where: { id: variantId, productId: id } })
    if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    // Another save (a second tab, the pricing sheet, a checkout taking stock)
    // since this form was opened: refuse rather than write stale values back.
    const stale = staleFields(before as unknown as Record<string, unknown>, expected)
    if (stale.length) return NextResponse.json({ error: staleMessage(stale), stale, current: before }, { status: 409 })
    const actor = { userId: session.user.id, userEmail: session.user.email }
    const variant = await prisma.$transaction(async (tx) => {
      const v = await tx.productVariant.update({
        where: { id: variantId },
        data: {
          ...data,
          sku: data.sku === null ? null : data.sku,
        },
      })
      if (data.price !== undefined) {
        await recordPriceChanges(tx, [{ productId: id, variantId, field: 'price', from: before.price, to: v.price }], actor, 'admin/products size edit')
      }
      await syncProductPrice(id, tx, actor)
      return v
    })
    await syncProductInventory(id)
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'product.variant.update',
      entityType: 'Product',
      entityId: id,
      metadata: {
        variantId,
        changes: Object.fromEntries(
          Object.keys(data).map((k) => [k, { from: before[k as keyof typeof before], to: variant[k as keyof typeof variant] }]),
        ),
      },
    })
    void purgeSlug(id)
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
