import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { resyncProductImages } from '@/lib/product-images'
import { z } from 'zod'
import { zodMessage } from '@/lib/zod-message'
import { revalidateCatalog } from '@/lib/catalog-cache'

const patchSchema = z.object({
  // Move this image to the front so it becomes the product-card image.
  makePrimary: z.boolean().optional(),
  alt: z.string().max(300).nullable().optional(),
  /** The size this photo shows (null = the whole product). */
  variantId: z.string().min(1).nullable().optional(),
})

async function guard() {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') return null
  return session
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; imageId: string }> },
) {
  const session = await guard()
  if (!session)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id, imageId } = await params
  try {
    const data = patchSchema.parse(await req.json())
    const image = await prisma.productImage.findFirst({ where: { id: imageId, productId: id }, select: { id: true } })
    if (!image) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (data.variantId) {
      const size = await prisma.productVariant.findFirst({ where: { id: data.variantId, productId: id }, select: { id: true } })
      if (!size) return NextResponse.json({ error: 'That size is not part of this product.' }, { status: 400 })
    }
    if (data.variantId !== undefined) {
      await prisma.productImage.update({ where: { id: imageId }, data: { variantId: data.variantId } })
    }

    if (data.makePrimary) {
      // Park it ahead of everything; resync repacks to a clean 0..n-1 and
      // mirrors the new position-0 URL into Product.image.
      await prisma.productImage.update({
        where: { id: imageId },
        data: { position: -1 },
      })
    }
    if (data.alt !== undefined) {
      await prisma.productImage.update({
        where: { id: imageId },
        data: { alt: data.alt },
      })
    }

    await resyncProductImages(id)

    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'product.image.update',
      entityType: 'Product',
      entityId: id,
      metadata: { imageId, makePrimary: data.makePrimary ?? false, ...(data.variantId !== undefined ? { variantId: data.variantId } : {}) },
    })

    revalidateCatalog() // store pages read cached catalogue data
    return NextResponse.json({ ok: true })
  } catch (error) {
    revalidateCatalog() // a failure may follow a write that did land
    if (error instanceof z.ZodError)
      return NextResponse.json({ error: zodMessage(error), issues: error.issues }, { status: 400 })
    console.error('Product image update error:', error)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; imageId: string }> },
) {
  const session = await guard()
  if (!session)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id, imageId } = await params
  try {
    await prisma.productImage.delete({ where: { id: imageId } })
    await resyncProductImages(id)

    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'product.image.delete',
      entityType: 'Product',
      entityId: id,
      metadata: { imageId },
    })

    revalidateCatalog() // store pages read cached catalogue data
    return NextResponse.json({ ok: true })
  } catch (error) {
    revalidateCatalog() // a failure may follow a write that did land
    console.error('Product image delete error:', error)
    return NextResponse.json({ error: 'Delete failed' }, { status: 500 })
  }
}
