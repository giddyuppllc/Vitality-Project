'use client'

import Image from 'next/image'
import { useSelectedSize } from '@/components/store/selected-size'

interface Img {
  id: string
  url: string
  alt: string | null
}

/**
 * The product photo. When the selected size has its own photo (an image
 * assigned to that size in admin), it is shown instead of the product photo,
 * with a soft cross-fade.
 */
export function ProductGallery({
  name,
  main,
  thumbs,
  sizeImages,
}: {
  name: string
  main: { url: string; alt: string | null }
  thumbs: Img[]
  sizeImages: Record<string, { url: string; alt: string | null }>
}) {
  const sel = useSelectedSize()
  const shown = (sel?.variantId && sizeImages[sel.variantId]) || main
  return (
    <div className="space-y-4">
      <div className="relative aspect-square rounded-2xl overflow-hidden glass group" data-tilt="0.6">
        <Image
          key={shown.url}
          src={shown.url}
          alt={shown.alt ?? name}
          fill
          sizes="(max-width: 1024px) 100vw, 50vw"
          className="object-contain p-6 animate-[fadeIn_.35s_ease-out] transition-transform duration-500 group-hover:scale-[1.03]"
          priority
          data-testid="product-main-image"
        />
      </div>
      {thumbs.length > 1 && (
        <div className="grid grid-cols-4 gap-3">
          {thumbs.slice(0, 4).map((img) => (
            <div key={img.id} className="relative aspect-square rounded-xl overflow-hidden glass">
              <Image src={img.url} alt={img.alt ?? name} fill sizes="(max-width: 1024px) 25vw, 12vw" className="object-cover" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
