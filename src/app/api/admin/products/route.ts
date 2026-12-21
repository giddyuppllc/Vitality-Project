import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { slugify } from '@/lib/utils'
import { logAudit } from '@/lib/audit'
import { recordStockMovement } from '@/lib/stock-ledger'
import { findSimilarProduct } from '@/lib/similar-product'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { DEFAULT_SIZE_NAME, recordPriceChanges, syncProductPrice } from '@/lib/product-price'

const productSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string(),
  shortDesc: z.string().optional(),
  /** Price of the first size — every product is sold in at least one size. */
  price: z.number().int().min(1, 'The price must be above $0'),
  /** Name of the first size ("10 mg"); "Standard" when left blank. */
  sizeName: z.string().trim().max(200).optional(),
  comparePrice: z.number().int().optional(),
  sku: z.string().optional(),
  categoryId: z.string().optional(),
  inventory: z.number().int().min(0).default(0),
  featured: z.boolean().default(false),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).default('DRAFT'),
  tags: z.array(z.string()).default([]),
  images: z.array(z.object({ url: z.string(), alt: z.string().optional(), position: z.number() })).default([]),
})

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const raw = await req.json()
    const force = raw?.force === true
    const { images, ...data } = productSchema.parse(raw)

    // Refuse to create a near-duplicate, and say WHICH product it looks like.
    //
    // The catalog grew five duplicate rows because two seeds upserted on slug,
    // and a slug cannot tell that "CJC-1295 w/DAC" and "CJC-1295 w/ DAC" are
    // the same product. The seed is fixed; this closes the same hole in the
    // admin path, where a typo used to silently produce a second product with
    // its own stock and its own URL.
    //
    // `force: true` in the body overrides it, for the genuine case of two
    // similarly-named products.
    const similar = await findSimilarProduct(data.name, data.sku ?? null)
    // A SKU clash can never be forced: the column is unique, so the insert
    // would fail anyway.
    if (similar && (!force || similar.reason === 'same-sku')) {
      return NextResponse.json(
        {
          error: 'duplicate',
          message:
            similar.reason === 'same-sku'
              ? `SKU ${data.sku} already belongs to "${similar.name}".`
              : `This looks like "${similar.name}", which already exists. Edit that instead, or resend with force to create a separate product.`,
          match: similar,
        },
        { status: 409 },
      )
    }

    // A forced near-duplicate can share its name's slug with the existing
    // product; the slug is unique, so suffix it instead of failing with a 500.
    const base = slugify(data.name) || 'product'
    let slug = base
    for (let n = 2; await prisma.product.findUnique({ where: { slug }, select: { id: true } }); n++) {
      slug = `${base}-${n}`
    }

    // The product and its first size in one go. The size price is the only
    // price (lib/product-price); Product.price starts equal to it and is
    // re-derived from the sizes by syncProductPrice from then on.
    const { sizeName, ...fields } = data
    const actor = { userId: session.user.id, userEmail: session.user.email }
    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          ...fields,
          slug,
          images: { create: images },
          variants: { create: [{ name: sizeName || DEFAULT_SIZE_NAME, sku: fields.sku, price: fields.price, inventory: fields.inventory }] },
        },
        include: { images: true, category: true, variants: true },
      })
      await recordPriceChanges(tx, [{ productId: created.id, variantId: created.variants[0].id, field: 'price', from: null, to: fields.price }], actor, 'admin/products created')
      await syncProductPrice(created.id, tx, actor)
      const v = created.variants[0]
      if (v.inventory !== 0) {
        await recordStockMovement(
          { productId: created.id, productName: created.name, variantId: v.id, variantName: v.name, delta: v.inventory, resultingLevel: v.inventory, reason: 'ADJUSTMENT', note: 'Opening stock (product created)', actor: { id: actor.userId, email: actor.userEmail } },
          tx,
        )
      }
      return created
    })
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'product.create',
      entityType: 'Product',
      entityId: product.id,
      metadata: { name: product.name, price: product.price },
    })
    revalidateCatalog() // store pages read cached catalogue data
    return NextResponse.json(product, { status: 201 })
  } catch (error) {
    revalidateCatalog() // a failure may follow a write that did land
    if (error instanceof z.ZodError) {
      const msg = error.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ')
      return NextResponse.json({ error: msg, issues: error.issues }, { status: 400 })
    }
    console.error('[admin/products POST] failed:', error)
    return NextResponse.json({ error: 'Failed to create product' }, { status: 500 })
  }
}
