import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { checkRateLimitKey, tooManyRequests } from '@/lib/rate-limit'
import { MAX_REVIEW_PHOTO_BYTES, PhotoError, reviewPhotoUrl, saveReviewPhoto } from '@/lib/review-photos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST multipart { file } — a buyer adds a photo to the review they are
 * writing. Image types only (decoded by content), size-capped, re-encoded
 * without metadata, stored privately. It shows publicly only once the review
 * is approved in admin → Reviews.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Sign in to add photos.' }, { status: 401 })
  const userId = session.user.id
  const limited = checkRateLimitKey(`review-photo:${userId}`, { limit: 15, windowMs: 60 * 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)

  // Reviews are for buyers only (api/reviews), so are their photos.
  const bought = await prisma.orderItem.findFirst({ where: { order: { userId, paymentStatus: 'PAID' } }, select: { id: true } })
  if (!bought) return NextResponse.json({ error: 'Photos can be added to reviews of products you bought.' }, { status: 403 })

  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > MAX_REVIEW_PHOTO_BYTES + 64 * 1024) return NextResponse.json({ error: 'Photo is too large (max 10 MB).' }, { status: 413 })
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a photo to upload.' }, { status: 400 })
  if (file.size > MAX_REVIEW_PHOTO_BYTES) return NextResponse.json({ error: 'Photo is too large (max 10 MB).' }, { status: 413 })
  try {
    const { id } = await saveReviewPhoto(userId, Buffer.from(await file.arrayBuffer()))
    return NextResponse.json({ id, url: reviewPhotoUrl(id) }, { status: 201 })
  } catch (err) {
    if (err instanceof PhotoError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[review-photos] upload failed:', err)
    return NextResponse.json({ error: 'Upload failed — try again.' }, { status: 500 })
  }
}
