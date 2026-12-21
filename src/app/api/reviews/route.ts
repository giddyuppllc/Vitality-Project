import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { notifyAdmin } from '@/lib/notify'
import { adminAlertEmail } from '@/lib/email-templates'
import { MAX_PHOTOS_PER_REVIEW, attachReviewPhotos } from '@/lib/review-photos'

const schema = z.object({
  productId: z.string(),
  rating: z.number().int().min(1).max(5),
  title: z.string().max(120).optional(),
  body: z.string().max(2000).optional(),
  // Uploaded first via /api/reviews/photos; private until the review is approved.
  photoIds: z.array(z.string().min(1).max(40)).max(MAX_PHOTOS_PER_REVIEW).optional(),
})

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const data = schema.parse(await req.json())

    // Must have purchased the product (paid order)
    const purchase = await prisma.orderItem.findFirst({
      where: {
        productId: data.productId,
        order: {
          userId: session.user.id,
          paymentStatus: 'PAID',
        },
      },
      select: { id: true },
    })
    if (!purchase) {
      return NextResponse.json(
        { error: 'You must purchase this product before reviewing it.' },
        { status: 403 },
      )
    }

    // One review per user per product
    const existing = await prisma.review.findFirst({
      where: { productId: data.productId, userId: session.user.id },
      select: { id: true },
    })
    if (existing) {
      return NextResponse.json(
        { error: 'You already reviewed this product.' },
        { status: 409 },
      )
    }

    const review = await prisma.review.create({
      data: {
        productId: data.productId,
        userId: session.user.id,
        rating: data.rating,
        title: data.title,
        body: data.body,
        approved: false,
      },
    })
    const photos = data.photoIds?.length ? await attachReviewPhotos(session.user.id, review.id, data.photoIds) : 0

    // Reviews are held for approval — tell the owner one is waiting.
    const product = await prisma.product.findUnique({ where: { id: data.productId }, select: { name: true } })
    const productName = product?.name ?? 'a product'
    void notifyAdmin({
      key: 'admin.review_new',
      dedupeKey: review.id,
      inapp: {
        type: 'REVIEW_NEW',
        title: `New ${data.rating}★ review on ${productName} — needs approval`,
        body: ([data.title, data.body].filter(Boolean).join(' — ').slice(0, 300) || 'No text, rating only.') + (photos ? ` (${photos} photo${photos === 1 ? '' : 's'})` : ''),
        link: '/admin/reviews',
        entityType: 'Review',
        entityId: review.id,
      },
      email: () =>
        adminAlertEmail({
          subject: `New ${data.rating}★ review on ${productName} — needs approval`,
          heading: 'A review is waiting for approval',
          intro: [data.title, data.body].filter(Boolean).join(' — ').slice(0, 600) || 'Rating only, no text.',
          rows: [
            ['Product', productName],
            ['Rating', `${data.rating} / 5`],
            ['Photos', photos ? String(photos) : 'None'],
            ['From', session.user.email ?? null],
          ],
          linkPath: '/admin/reviews',
          linkLabel: 'Moderate reviews',
        }),
    })

    return NextResponse.json(review, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError)
      return NextResponse.json({ error: error.issues }, { status: 400 })
    console.error('Review create error:', error)
    return NextResponse.json(
      { error: 'Failed to create review' },
      { status: 500 },
    )
  }
}
