'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { History, X } from 'lucide-react'
import { useRecentlyViewed } from '@/hooks/useRecentlyViewed'
import { formatPrice } from '@/lib/utils'
import { displayPrice, hasPriceRange } from '@/lib/display-price'
import { productImage, isFallbackImage } from '@/lib/product-image'

interface PublicTile {
  id: string
  name: string
  slug: string
  price: number
  images: { url: string; alt: string | null }[]
  category: { name: string; slug: string } | null
  variants: { id: string; name: string; price: number }[]
}

/** Records a product page view (ids only, this device). Renders nothing. */
export function RecordRecentlyViewed({ productId }: { productId: string }) {
  const record = useRecentlyViewed((s) => s.record)
  useEffect(() => {
    record(productId)
  }, [productId, record])
  return null
}

/**
 * "Recently viewed" strip (product pages + cart). Ids come from this device;
 * everything shown comes from the public product API (ACTIVE products only,
 * public fields only), so a product taken off sale simply drops out.
 */
export function RecentlyViewed({ excludeIds = [], limit = 6 }: { excludeIds?: string[]; limit?: number }) {
  const ids = useRecentlyViewed((s) => s.ids)
  const clear = useRecentlyViewed((s) => s.clear)
  const exclude = new Set(excludeIds)
  const wanted = ids.filter((id) => !exclude.has(id)).slice(0, limit)
  const key = wanted.join(',')
  const [rows, setRows] = useState<PublicTile[]>([])

  useEffect(() => {
    if (!key) {
      setRows([])
      return
    }
    let cancelled = false
    fetch(`/api/products?ids=${encodeURIComponent(key)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: PublicTile[]) => {
        if (cancelled || !Array.isArray(data)) return
        const byId = new Map(data.map((p) => [p.id, p]))
        // Most recently viewed first.
        setRows(key.split(',').map((id) => byId.get(id)).filter((p): p is PublicTile => !!p))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [key])

  if (rows.length === 0) return null

  return (
    <section className="mt-16" aria-labelledby="recently-viewed-heading" data-testid="recently-viewed">
      <div className="flex items-center justify-between mb-6 gap-3">
        <h2 id="recently-viewed-heading" className="text-2xl font-bold flex items-center gap-2">
          <History className="w-5 h-5 text-brand-400" aria-hidden /> Recently viewed
        </h2>
        <button
          type="button"
          onClick={clear}
          className="inline-flex items-center gap-1 text-xs text-white/40 hover:text-white transition-colors"
        >
          <X className="w-3.5 h-3.5" /> Clear history
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {rows.map((p) => {
          const price = displayPrice(p)
          return (
            <Link key={p.id} href={`/products/${p.slug}`} className="group glass rounded-2xl overflow-hidden card-hover">
              <div className="relative aspect-square bg-dark-800">
                <Image
                  src={productImage(p)}
                  alt={p.images[0]?.alt ?? p.name}
                  fill
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 16vw"
                  className={`${isFallbackImage(p) ? 'object-contain p-3' : 'object-cover'} group-hover:scale-105 transition-transform duration-500`}
                />
              </div>
              <div className="p-3">
                <h3 className="font-medium text-white text-sm line-clamp-2">{p.name}</h3>
                <p className="text-sm mt-1">
                  {price !== null ? (
                    <>
                      {hasPriceRange(p) && <span className="text-[10px] text-white/40 uppercase tracking-wider mr-1">from</span>}
                      <span className="font-semibold">{formatPrice(price)}</span>
                    </>
                  ) : (
                    <span className="text-xs text-white/40">Currently unavailable</span>
                  )}
                </p>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
