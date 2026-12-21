'use client'

import Link from 'next/link'
import Image from 'next/image'
import { ShoppingCart } from 'lucide-react'
import { formatPrice } from '@/lib/utils'
import type { CardProduct } from '@/types'
import { displayPrice, discountPercent, sellableVariants } from '@/lib/display-price'
import { memberDisplay } from '@/lib/member-price'
import { PriceTag, useMemberPricing } from '@/components/store/member-pricing'

interface ProductCardProps {
  product: CardProduct
}

export function ProductCard({ product }: ProductCardProps) {
  // Card displays the lowest variant price as the "from" price so removing
  // a variant in admin automatically corrects the card without a separate
  // Product.price recompute. Falls back to Product.price if no variants.
  // Shared rule (lib/display-price): a product whose only variants are $0 is
  // not sellable — it used to fall back to the stale Product.price here.
  const fromPrice = displayPrice(product)
  const pricing = useMemberPricing()
  const pair = memberDisplay(product, pricing)

  const discountPct = discountPercent(product.comparePrice, fromPrice)

  // Variant labels (e.g. "5 mg, 10 mg, 30 mg") so customers can see sizes
  // on the listing page without clicking through. Sorted by price ascending.
  const variantLabels = sellableVariants(product.variants).map((v) => v.name)

  // Use the product's own primary image (first by position) when one has been
  // uploaded in admin; otherwise fall back to the shared default vial so
  // image-less products look exactly as before. Real photos fill the tile
  // (cover); the transparent default vial stays padded/contained.
  const uploadedImage = product.images?.[0]?.url
  const cardImage = uploadedImage || "/products/vial-default-600.png"
  // A second photo (another size's vial) cross-fades in on hover (desktop).
  const hoverImage = product.images?.[1]?.url

  return (
    <Link
      href={`/products/${product.slug}`}
      className="group glass rounded-2xl overflow-hidden card-hover cursor-pointer flex flex-col h-full"
    >
        {/* Image */}
        <div className="relative aspect-square bg-dark-800 overflow-hidden">
          {/* Soft stage light under the vial: brightens on hover. */}
          <div
            aria-hidden="true"
            className="absolute inset-x-[12%] bottom-[6%] h-1/3 rounded-full bg-brand-500/25 blur-2xl opacity-40 transition-opacity duration-500 group-hover:opacity-90"
          />
          <div className="store-pan absolute inset-0">
            <Image
              src={cardImage}
              alt={product.images?.[0]?.alt || product.name}
              fill
              sizes="(max-width: 640px) 50vw, (max-width: 1280px) 33vw, 300px"
              className={`store-photo-main ${hoverImage ? 'has-alt' : ''} ${uploadedImage ? 'object-cover' : 'object-contain p-4'}`}
            />
            {hoverImage && (
              <Image
                src={hoverImage}
                alt=""
                aria-hidden="true"
                fill
                sizes="(max-width: 640px) 50vw, (max-width: 1280px) 33vw, 300px"
                className="store-photo-alt object-cover hidden [@media(hover:hover)]:block"
              />
            )}
          </div>

          {discountPct && (
            <div className="absolute top-3 left-3 z-[2] bg-brand-500 text-white text-xs font-bold px-2 py-1 rounded-lg shadow-[0_6px_18px_-6px_rgba(98,112,242,0.9)]">
              -{discountPct}%
            </div>
          )}
        </div>

        {/* Info */}
        <div className="p-3 sm:p-4 flex flex-col flex-1">
          <div className="flex items-center justify-between gap-2 mb-1">
            {product.category && (
              <p className="text-[10px] sm:text-xs text-brand-300 uppercase tracking-wider truncate">{product.category.name}</p>
            )}
            <span className="text-[10px] text-white/60 font-medium tracking-wide shrink-0">RUO</span>
          </div>
          <h3 className="font-semibold text-white text-sm sm:text-base mb-1.5 line-clamp-2 transition-colors group-hover:text-brand-100">{product.name}</h3>
          {variantLabels.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-2">
              {variantLabels.map((label) => (
                <span
                  key={label}
                  className="store-chip inline-block text-[10px] font-medium text-white/70 bg-white/5 border border-white/10 rounded-md px-1.5 py-0.5"
                >
                  {label}
                </span>
              ))}
            </div>
          )}
          <div className="mt-auto flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              {pair ? (
                <PriceTag list={pair.list} member={pair.member} size="sm" from={variantLabels.length > 1} />
              ) : (
                <span className="text-sm text-white/60">Currently unavailable</span>
              )}
              {discountPct !== null && product.comparePrice && (
                <span className="text-sm text-white/40 line-through">{formatPrice(product.comparePrice)}</span>
              )}
            </div>
            <span
              aria-hidden="true"
              className="hidden sm:inline-flex items-center gap-1.5 shrink-0 rounded-lg border border-brand-500/60 px-2.5 py-1.5 text-xs font-medium text-brand-300 opacity-0 translate-x-1 transition-all duration-300 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              View
            </span>
          </div>
        </div>
    </Link>
  )
}
