import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { notifyIfHidden, productStatusAuditRow, setProductStatus } from '@/lib/products'
import { purgeProductCache } from '@/lib/cloudflare-purge'
import { z } from 'zod'
import { hasVariants } from '@/lib/product-stock'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { staleFields, staleMessage } from '@/lib/product-price'

const updateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  shortDesc: z.string().optional(),
  price: z.number().int().min(0).optional(),
  comparePrice: z.number().int().nullable().optional(),
  salePrice: z.number().int().nullable().optional(),
  // null (or an emptied box) clears the SKU.
  sku: z.string().trim().nullable().optional().transform((v) => (v === '' ? null : v)),
  categoryId: z.string().nullable().optional(),
  inventory: z.number().int().min(0).optional(),
  /** Low-stock alert level for this product; null = the store-wide level. */
  lowStockThreshold: z.number().int().min(0).max(1000).nullable().optional(),
  featured: z.boolean().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
  tags: z.array(z.string()).optional(),
  /** Search title/description; null or blank = the name / short description. */
  seoTitle: z.string().trim().max(70).nullable().optional().transform((v) => (v === '' ? null : v)),
  seoDesc: z.string().trim().max(170).nullable().optional().transform((v) => (v === '' ? null : v)),
  /**
   * The value of each changed field as the form showed it when opened. If the
   * row holds something else now, the save is refused (409) rather than
   * overwriting a newer edit with a stale form (lib/product-price staleFields).
   */
  expected: z.record(z.string(), z.unknown()).optional(),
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
  if (!await guard()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const product = await prisma.product.findUnique({
    where: { id },
    include: { images: { orderBy: { position: 'asc' } }, category: true },
  })
  if (!product) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(product)
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await guard()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  try {
    const { expected, ...data } = updateSchema.parse(await req.json())

    const before = await prisma.product.findUnique({ where: { id }, include: { _count: { select: { variants: true } } } })
    if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const stale = staleFields(before as unknown as Record<string, unknown>, expected)
    if (stale.length) {
      return NextResponse.json({ error: staleMessage(stale), stale }, { status: 409 })
    }

    // A SKU is unique across products. Check it up front so a clash comes
    // back as a clear 409 naming the other product — and so nothing is
    // half-saved (status used to be committed before the update failed).
    if (data.sku) {
      const clash = await prisma.product.findFirst({
        where: { sku: data.sku, NOT: { id } },
        select: { name: true },
      })
      if (clash) {
        return NextResponse.json(
          { error: `SKU ${data.sku} already belongs to "${clash.name}".` },
          { status: 409 },
        )
      }
    }

    // All other fields update normally; we omit `status` from the
    // update payload because the helper below handles it (writing it twice
    // would be a no-op but the second write would not be audit-logged).
    const { status: _status, ...rest } = data

    // Stock is DERIVED when a product has variants — the variants hold it and
    // checkout decrements them. Accepting an `inventory` write here is exactly
    // how the two ledgers drifted apart (22 of 24 active products disagreed,
    // five variants negative). Drop it rather than fail the whole save: the
    // rest of the edit is legitimate, and the UI marks the field read-only.
    const sized = before._count.variants > 0
    const ignored: string[] = []
    if (rest.inventory !== undefined && sized) {
      delete (rest as { inventory?: number }).inventory
    }
    // Product.price is DERIVED from the sizes (lib/product-price
    // syncProductPrice) — the size price is the only price checkout charges.
    // A product-level price write "saved" a number nobody was charged, so it
    // is never written here; it is reported back as ignored.
    if (rest.price !== undefined) {
      if (rest.price !== before.price) ignored.push('price')
      delete (rest as { price?: number }).price
    }
    void hasVariants
    // ONE batched transaction: the field update (status included), the
    // price-history rows and the audit rows go out together — a status-only
    // save used to be ~12 sequential round trips (1.7–3.3 s on the live DB).
    const actor = { userId: session.user.id, userEmail: session.user.email }
    const statusChange = data.status !== undefined && data.status !== before.status ? data.status : null
    const update = { ...rest, ...(statusChange ? { status: statusChange } : {}) }
    const priceRows = (['comparePrice', 'salePrice'] as const)
      .filter((f) => rest[f] !== undefined && rest[f] !== before[f])
      .map((f) => ({ productId: id, variantId: null, field: f, from: before[f], to: rest[f] ?? null }))
    const auditRows = [
      ...priceRows.map((c) => ({
        userId: actor.userId ?? undefined,
        userEmail: actor.userEmail ?? undefined,
        action: 'price.change',
        entityType: 'Product',
        entityId: id,
        metadata: JSON.stringify({ variantId: null, field: c.field, from: c.from, to: c.to, source: 'admin/products edit' }),
      })),
      ...(statusChange ? [productStatusAuditRow(before, statusChange, { ...actor, source: 'admin/products PATCH' })] : []),
      {
        userId: actor.userId ?? undefined,
        userEmail: actor.userEmail ?? undefined,
        action: 'product.update',
        entityType: 'Product',
        entityId: id,
        metadata: JSON.stringify({ changes: Object.keys(data) }),
      },
    ]
    // A stock edit on a product sold without sizes goes on the stock ledger.
    const stockEdit = rest.inventory !== undefined && rest.inventory !== before.inventory ? rest.inventory : null
    const [product] = await prisma.$transaction([
      Object.keys(update).length ? prisma.product.update({ where: { id }, data: update }) : prisma.product.findUniqueOrThrow({ where: { id } }),
      prisma.auditLog.createMany({ data: auditRows }),
      ...(stockEdit !== null
        ? [
            prisma.stockMovement.create({
              data: {
                productId: id,
                productName: rest.name ?? before.name,
                delta: stockEdit - before.inventory,
                resultingLevel: stockEdit,
                reason: 'ADJUSTMENT',
                note: 'Stock set in the product editor',
                actorId: actor.userId ?? null,
                actorEmail: actor.userEmail ?? null,
              },
            }),
          ]
        : []),
    ])
    if (statusChange) await notifyIfHidden(before, statusChange, { ...actor, source: 'admin/products PATCH' })

    // Purge Cloudflare edge cache so the new product data is visible to
    // every visitor immediately, not whenever the edge TTL expires.
    // Fire-and-forget; admin save is not blocked on the purge call.
    void purgeProductCache({ slug: product.slug }).catch((err) =>
      console.error('[admin/products PATCH] cloudflare purge failed:', err),
    )

    revalidateCatalog() // store pages read cached catalogue data
    return NextResponse.json({ ...product, ignored })
  } catch (error) {
    revalidateCatalog() // a failure may follow a write that did land
    if (error instanceof z.ZodError) {
      const msg = error.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ')
      return NextResponse.json({ error: msg, issues: error.issues }, { status: 400 })
    }
    console.error('[admin/products PATCH] failed:', error)
    return NextResponse.json({ error: 'Failed to update product' }, { status: 500 })
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await guard()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  // Soft-delete = archive. The helper writes the AuditLog row + the
  // AdminNotification (if the product was ACTIVE and isn't an internal
  // placeholder) so a stray DELETE click is visible in the inbox.
  await setProductStatus(id, 'ARCHIVED', {
    userId: session.user.id,
    userEmail: session.user.email,
    source: 'admin/products DELETE (soft-delete)',
  })
  await logAudit({
    userId: session.user.id,
    userEmail: session.user.email,
    action: 'product.delete',
    entityType: 'Product',
    entityId: id,
  })
  revalidateCatalog() // store pages read cached catalogue data
  return NextResponse.json({ ok: true })
}
