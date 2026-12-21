import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { prisma } from '@/lib/prisma'
import { catalogCached } from '@/lib/catalog-cache'

/**
 * Review photos.
 *
 * Customer uploads are decoded BY CONTENT with sharp (anything that isn't a
 * real image is refused), EXIF-rotated, downscaled and re-encoded to JPEG —
 * re-encoding drops all metadata (GPS, device), since .withMetadata() is never
 * asked for. Files are PRIVATE: written outside public/ under
 * <cwd>/private-uploads/reviews (the docker volume already mounted for
 * private uploads) and served only through /api/reviews/photos/[id], which
 * shows a photo publicly only once its review is approved (moderation).
 */

export const MAX_REVIEW_PHOTO_BYTES = 10 * 1024 * 1024
export const MAX_PHOTOS_PER_REVIEW = 3
const MAX_DIMENSION = 1600

function photoPath(bucket: string, file?: string): string {
  const root = process.env.REVIEW_PHOTOS_DIR
    ? path.resolve(process.env.REVIEW_PHOTOS_DIR) // tests: a temp dir
    : path.join(process.cwd(), 'private-uploads', 'reviews')
  return file ? path.join(root, bucket, file) : path.join(root, bucket)
}

const BUCKET_RE = /^\d{4}-\d{2}$/
const FILE_RE = /^[0-9a-f-]{36}\.jpg$/

export class PhotoError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

/** Normalise + store one photo for a signed-in customer; returns the row id. */
export async function saveReviewPhoto(userId: string, input: Buffer): Promise<{ id: string }> {
  if (input.length > MAX_REVIEW_PHOTO_BYTES) throw new PhotoError('Photo is too large (max 10 MB).', 413)
  let jpeg: Buffer
  try {
    const img = sharp(input, { failOn: 'none', limitInputPixels: 50_000_000 })
    const meta = await img.metadata()
    if (!meta.format || !['jpeg', 'png', 'webp', 'heif', 'avif', 'gif', 'tiff'].includes(meta.format)) throw new Error('format')
    jpeg = await img
      .rotate()
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer()
  } catch {
    throw new PhotoError('That file is not a photo we can read. Use a JPG, PNG, WebP or phone photo.', 415)
  }
  const now = new Date()
  const bucket = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
  const file = `${randomUUID()}.jpg`
  await mkdir(photoPath(bucket), { recursive: true })
  await writeFile(photoPath(bucket, file), jpeg)
  const row = await prisma.reviewPhoto.create({ data: { userId, bucket, file }, select: { id: true } })
  return row
}

/** Link the customer's own, not-yet-used uploads to their new review. Returns how many were attached. */
export async function attachReviewPhotos(userId: string, reviewId: string, ids: string[]): Promise<number> {
  const unique = [...new Set(ids)].slice(0, MAX_PHOTOS_PER_REVIEW)
  if (!unique.length) return 0
  const r = await prisma.reviewPhoto.updateMany({ where: { id: { in: unique }, userId, reviewId: null }, data: { reviewId } })
  return r.count
}

/** Who may see a photo: anyone once the review is approved; before that only admins and the uploader. */
export async function readReviewPhoto(id: string, viewer: { id?: string | null; role?: string | null } | null): Promise<{ bytes: Buffer; isPublic: boolean } | null> {
  const row = await prisma.reviewPhoto.findUnique({ where: { id } })
  if (!row || !BUCKET_RE.test(row.bucket) || !FILE_RE.test(row.file)) return null
  const review = row.reviewId ? await prisma.review.findUnique({ where: { id: row.reviewId }, select: { approved: true } }) : null
  const isPublic = !!review?.approved
  if (!isPublic && viewer?.role !== 'ADMIN' && viewer?.id !== row.userId) return null
  try {
    return { bytes: await readFile(photoPath(row.bucket, row.file)), isPublic }
  } catch {
    return null
  }
}

/** Remove a review's photos (files + rows) — used when a review is deleted. */
export async function deleteReviewPhotos(reviewId: string): Promise<void> {
  const rows = await prisma.reviewPhoto.findMany({ where: { reviewId } })
  for (const r of rows) {
    if (BUCKET_RE.test(r.bucket) && FILE_RE.test(r.file)) await unlink(photoPath(r.bucket, r.file)).catch(() => undefined)
  }
  await prisma.reviewPhoto.deleteMany({ where: { reviewId } })
}

export const reviewPhotoUrl = (id: string) => `/api/reviews/photos/${id}`

/**
 * Per product page: photos of approved reviews, and which approved reviews
 * come from a verified buyer (a paid order containing this product). Shared
 * catalogue cache — review moderation already invalidates it.
 */
export function getReviewExtras(productId: string): Promise<{ photos: Record<string, string[]>; verified: string[] }> {
  return catalogCached(`review-extras:${productId}`, async () => {
    const reviews = await prisma.review.findMany({ where: { productId, approved: true }, select: { id: true, userId: true } })
    if (!reviews.length) return { photos: {}, verified: [] }
    const [photos, buyers] = await Promise.all([
      prisma.reviewPhoto.findMany({ where: { reviewId: { in: reviews.map((r) => r.id) } }, orderBy: { createdAt: 'asc' }, select: { id: true, reviewId: true } }),
      prisma.order.findMany({
        where: { userId: { in: [...new Set(reviews.map((r) => r.userId))] }, paymentStatus: { in: ['PAID', 'PARTIALLY_REFUNDED'] }, items: { some: { productId } } },
        select: { userId: true },
        distinct: ['userId'],
      }),
    ])
    const byReview: Record<string, string[]> = {}
    for (const p of photos) if (p.reviewId) (byReview[p.reviewId] ??= []).push(p.id)
    const buyerIds = new Set(buyers.map((b) => b.userId))
    return { photos: byReview, verified: reviews.filter((r) => buyerIds.has(r.userId)).map((r) => r.id) }
  })
}
