import Link from 'next/link'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { Heart } from 'lucide-react'
import type { Metadata } from 'next'
import { getSharedWishlist } from '@/lib/wishlist-share'
import { formatPrice } from '@/lib/utils'
import { displayPrice, hasPriceRange } from '@/lib/display-price'
import { productImage, isFallbackImage } from '@/lib/product-image'

// Private-by-link: never indexed, never cached as a public page.
export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Shared wishlist',
  robots: { index: false, follow: false, nocache: true },
}

export default async function SharedWishlistPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const list = await getSharedWishlist(token)
  if (!list) notFound()

  const title = list.ownerFirstName ? `${list.ownerFirstName}’s wishlist` : 'A shared wishlist'

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="mb-8 flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center">
          <Heart className="w-5 h-5 text-brand-400" aria-hidden />
        </div>
        <div>
          <h1 className="text-3xl font-bold">{title}</h1>
          <p className="text-white/40 text-sm mt-0.5">
            {list.products.length} product{list.products.length === 1 ? '' : 's'} · prices are today&apos;s list prices
          </p>
        </div>
      </div>

      {list.products.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center">
          <Heart className="w-14 h-14 text-white/10 mx-auto mb-4" aria-hidden />
          <p className="text-white/60 mb-4">Nothing on this wishlist is available right now.</p>
          <Link href="/products" className="text-brand-400 hover:text-brand-300 text-sm">Browse products</Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
          {list.products.map((p) => {
            const price = displayPrice(p)
            return (
              <Link key={p.id} href={`/products/${p.slug}`} className="group glass rounded-2xl overflow-hidden card-hover">
                <div className="relative aspect-square bg-dark-800">
                  <Image
                    src={productImage(p)}
                    alt={p.images[0]?.alt ?? p.name}
                    fill
                    sizes="(max-width: 768px) 50vw, 25vw"
                    className={`${isFallbackImage(p) ? 'object-contain p-4' : 'object-cover'} group-hover:scale-105 transition-transform duration-500`}
                  />
                </div>
                <div className="p-4">
                  {p.category && <p className="text-[10px] text-brand-400 uppercase tracking-wider mb-1">{p.category.name}</p>}
                  <h2 className="font-semibold text-white text-sm mb-1 line-clamp-2">{p.name}</h2>
                  {price !== null ? (
                    <p className="font-bold text-white">
                      {hasPriceRange(p) && <span className="text-[11px] font-normal text-white/40 uppercase tracking-wider mr-1">from</span>}
                      {formatPrice(price)}
                    </p>
                  ) : (
                    <p className="text-xs text-white/40">Currently unavailable</p>
                  )}
                </div>
              </Link>
            )
          })}
        </div>
      )}

      <p className="mt-10 text-[11px] text-white/40 leading-relaxed max-w-2xl">
        For Research Use Only. Not for human consumption. Not intended to diagnose, treat, cure, or prevent any disease.
      </p>
    </div>
  )
}
