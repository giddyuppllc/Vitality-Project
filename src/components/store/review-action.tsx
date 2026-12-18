import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { Edit3 } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/**
 * "Write a Review" for a shopper who has bought this product (a PAID order),
 * or "You reviewed this product." once they have. Per-user, so the product
 * page renders it inside <Suspense> and it is never part of cached data.
 */
export async function ReviewAction({ productId, slug }: { productId: string; slug: string }) {
  const session = await getServerSession(authOptions)
  const userId = session?.user?.id
  if (!userId) return null

  const [purchase, existing] = await Promise.all([
    prisma.orderItem.findFirst({
      where: { productId, order: { userId, paymentStatus: 'PAID' } },
      select: { id: true },
    }),
    prisma.review.findFirst({ where: { productId, userId }, select: { id: true } }),
  ])
  if (!purchase) return null

  if (existing) {
    return (
      <span className="text-white/40 text-sm">
        You reviewed this product.
      </span>
    )
  }
  return (
    <Link
      href={`/products/${slug}/review`}
      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-500/15 text-brand-400 hover:bg-brand-500/25 transition-colors text-sm font-medium"
    >
      <Edit3 className="w-4 h-4" /> Write a Review
    </Link>
  )
}
