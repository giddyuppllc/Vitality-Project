import { notFound } from 'next/navigation'
import { cache } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatPrice } from '@/lib/utils'
import { AddToCartButton } from '@/components/store/add-to-cart-button'
import { WishlistButton } from '@/components/store/wishlist-button'
import { Badge } from '@/components/ui/badge'
import { Shield, Package, Zap, Edit3 } from 'lucide-react'
import type { Metadata } from 'next'
import { getRelatedProducts } from '@/lib/recommendations'
import { PairWithAntiInflammatory } from '@/components/store/pair-with-anti-inflammatory'
import { NoRefundsNotice } from '@/components/store/no-refunds-notice'
import { ProductCoaSection } from '@/components/store/product-coa-section'
import { displayPrice, highestPrice, hasPriceRange, discountPercent, sellableVariants } from '@/lib/display-price'
import { MemberPriceHeadline } from '@/components/store/member-price-headline'
import { productImage, isFallbackImage } from '@/lib/product-image'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'

interface Props {
  params: Promise<{ slug: string }>
}

// cache(): generateMetadata and the page both ask for the product; without it
// the whole include tree (product, images, category, variants, reviews+users)
// was queried twice per view.
const getProduct = cache(async (slug: string) => {
  return prisma.product.findUnique({
    where: { slug, status: 'ACTIVE' },
    include: {
      images: { orderBy: { position: 'asc' } },
      category: true,
      variants: { orderBy: { price: 'asc' } },
      reviews: {
        where: { approved: true },
        include: { user: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      },
    },
  })
})

/**
 * Lab reports for this product. CoAs are keyed to a product by `productSlug`
 * (the clean link) or, for records uploaded with just a free-text name, by a
 * case-insensitive `productName` match. Newest test first.
 */
async function getProductCoas(slug: string, name: string) {
  return prisma.certificateOfAnalysis.findMany({
    where: {
      OR: [{ productSlug: slug }, { productName: { equals: name, mode: 'insensitive' } }],
    },
    select: {
      id: true,
      variant: true,
      lotNumber: true,
      documentUrl: true,
      purity: true,
      testingLab: true,
      testDate: true,
    },
    orderBy: [{ testDate: 'desc' }, { createdAt: 'desc' }],
    take: 12,
  })
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const product = await getProduct(slug)
  if (!product) return {}
  return {
    title: product.seoTitle ?? product.name,
    description: product.seoDesc ?? product.shortDesc ?? undefined,
  }
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params
  const product = await getProduct(slug)
  if (!product) notFound()

  const mainImage = product.images[0]
  // Price shown = price charged (see lib/display-price). null → nothing sellable.
  const price = displayPrice(product)
  const maxPrice = highestPrice(product)
  const priceRange = hasPriceRange(product)
  const sellable = price !== null
  const inStock =
    sellable &&
    (product.variants.length > 0
      ? sellableVariants(product.variants).some((v) => v.inventory > 0)
      : product.inventory > 0)
  const discountPct = discountPercent(product.comparePrice, price)

  // Independent reads run together. They ran one after another; each Prisma
  // include is its own round trip, and live TTFB for a product page was ~5.3 s
  // (vs ~0.3 s for a static page).
  const [related, coas, session] = await Promise.all([
    getRelatedProducts(product.id, 4),
    getProductCoas(product.slug, product.name),
    getServerSession(authOptions),
  ])

  // Determine if current user has purchased this product (to show review button)
  let canReview = false
  let alreadyReviewed = false
  if (session?.user?.id) {
    const purchase = await prisma.orderItem.findFirst({
      where: {
        productId: product.id,
        order: { userId: session.user.id, paymentStatus: 'PAID' },
      },
      select: { id: true },
    })
    canReview = !!purchase
    if (canReview) {
      const existing = await prisma.review.findFirst({
        where: { productId: product.id, userId: session.user.id },
        select: { id: true },
      })
      alreadyReviewed = !!existing
    }
  }

  const productJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.shortDesc || product.description?.slice(0, 500) || product.name,
    sku: product.sku || product.id,
    image: product.images.map((i) => i.url),
    url: `${APP_URL}/products/${product.slug}`,
    brand: {
      '@type': 'Brand',
      name: 'The Vitality Project',
    },
    // Same figure the cart charges. A range of sizes is an AggregateOffer;
    // a product with nothing sellable publishes no offer at all rather than
    // advertising a price nobody can pay.
    ...(price !== null && {
      offers: priceRange
        ? {
            '@type': 'AggregateOffer',
            url: `${APP_URL}/products/${product.slug}`,
            priceCurrency: 'USD',
            lowPrice: (price / 100).toFixed(2),
            highPrice: ((maxPrice ?? price) / 100).toFixed(2),
            offerCount: sellableVariants(product.variants).length,
            availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
          }
        : {
            '@type': 'Offer',
            url: `${APP_URL}/products/${product.slug}`,
            priceCurrency: 'USD',
            price: (price / 100).toFixed(2),
            availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
          },
    }),
    ...(product.reviews.length > 0 && {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: (
          product.reviews.reduce((s, r) => s + r.rating, 0) / product.reviews.length
        ).toFixed(1),
        reviewCount: product.reviews.length,
      },
    }),
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
        {/* Images */}
        <div className="space-y-4">
          <div className="relative aspect-square rounded-2xl overflow-hidden glass">
            <Image
              src={productImage(product, true)}
              alt={mainImage?.alt ?? product.name}
              fill
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-contain p-6"
              priority
            />
          </div>
          {product.images.length > 1 && (
            <div className="grid grid-cols-4 gap-3">
              {product.images.slice(0, 4).map((img, i) => (
                <div key={img.id} className="relative aspect-square rounded-xl overflow-hidden glass">
                  <Image src={img.url} alt={img.alt ?? product.name} fill sizes="(max-width: 1024px) 25vw, 12vw" className="object-cover" />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Info */}
        <div className="space-y-6">
          {product.category && (
            <Badge variant="info">{product.category.name}</Badge>
          )}

          <div>
            <h1 className="text-3xl font-bold mb-2">{product.name}</h1>
            {product.sku && <p className="text-white/50 text-sm">SKU: {product.sku}</p>}
          </div>

          {/* Price */}
          {price !== null ? (
            <div className="flex items-baseline gap-3">
              <MemberPriceHeadline product={{ price: product.price, memberPrice: product.memberPrice, variants: product.variants }} from={priceRange} />
              {discountPct !== null && product.comparePrice && (
                <>
                  <span className="text-xl text-white/40 line-through">{formatPrice(product.comparePrice)}</span>
                  <Badge variant="success">-{discountPct}%</Badge>
                </>
              )}
            </div>
          ) : null}

          {/* Availability — matches the per-size badges: checkout does not gate
              on stock (drop-ship), so zero stock is a pre-order, not "out". */}
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${!sellable ? 'bg-red-400' : inStock ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span className={`text-sm ${!sellable ? 'text-red-400' : inStock ? 'text-emerald-400' : 'text-amber-300'}`}>
              {!sellable ? 'Currently unavailable' : inStock ? 'In Stock' : 'Available to pre-order'}
            </span>
          </div>

          {/* Partial-stock notice — 10mg + 20mg in stock; larger sizes on pre-order. */}
          {product.slug === 'retatrutide' && (
            <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-200/90">
              <p className="font-semibold text-amber-200 mb-1">
                10 mg + 20 mg in stock now.
              </p>
              <p className="text-amber-200/80 leading-relaxed">
                30 mg and larger sizes ship in 3–4 weeks. Select your size below — in-stock options ship within 2 business days.
              </p>
            </div>
          )}

          {/* Short description */}
          {product.shortDesc && (
            <p className="text-white/60 leading-relaxed">{product.shortDesc}</p>
          )}

          {/* Add to cart */}
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <AddToCartButton
                product={{
                  id: product.id,
                  name: product.name,
                  price: product.price,
                  memberPrice: product.memberPrice,
                  slug: product.slug,
                  image: mainImage?.url,
                  inventory: product.inventory,
                  variants: product.variants,
                }}
              />
            </div>
            <WishlistButton
              product={{
                id: product.id,
                name: product.name,
                slug: product.slug,
                price: price ?? product.price,
                image: mainImage?.url,
              }}
              size="lg"
            />
          </div>

          {/* All-sales-final notice — compact, links to full policy */}
          <NoRefundsNotice variant="compact" />

          {/* Trust badges */}
          <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/10">
            {[
              { icon: Shield, label: 'Private & Secure' },
              { icon: Package, label: 'Discreet Shipping' },
              { icon: Zap, label: 'Lab Tested' },
            ].map((item) => (
              <div key={item.label} className="flex flex-col items-center gap-2 text-center">
                <item.icon className="w-5 h-5 text-brand-400" />
                <span className="text-xs text-white/40">{item.label}</span>
              </div>
            ))}
          </div>

          {/* RUO Disclaimer */}
          <div className="rounded-xl border border-white/10 bg-white/3 px-4 py-3">
            <p className="text-[11px] text-white/55 leading-relaxed">
              <strong className="text-white/75">For Research Use Only.</strong> Not for human consumption. Not intended to diagnose, treat, cure, or prevent any disease. Not evaluated by the FDA. By purchasing you confirm these are for legitimate research purposes.
            </p>
          </div>
        </div>
      </div>

      {/* Full description / "Product Details" section removed per owner request
          2026-06-08. Data is preserved in Product.description (still used for SEO
          meta + card fallbacks); restore by re-adding the block here. */}

      {/* Third-party lab reports (CoA) — only renders when this product has one */}
      <ProductCoaSection coas={coas} />

      {/* Pair-with anti-inflammatory recommendation (BPC-157 + TB-500) */}
      <PairWithAntiInflammatory
        currentSlug={product.slug}
        currentCategorySlug={product.category?.slug}
      />

      {/* Reviews */}
      <div className="mt-12">
        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <h2 className="text-2xl font-bold">
            Reviews ({product.reviews.length})
          </h2>
          {canReview && !alreadyReviewed && (
            <Link
              href={`/products/${product.slug}/review`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-500/15 text-brand-400 hover:bg-brand-500/25 transition-colors text-sm font-medium"
            >
              <Edit3 className="w-4 h-4" /> Write a Review
            </Link>
          )}
          {canReview && alreadyReviewed && (
            <span className="text-white/40 text-sm">
              You reviewed this product.
            </span>
          )}
        </div>
        {product.reviews.length > 0 ? (
          <div className="space-y-4">
            {product.reviews.map((review) => (
              <div key={review.id} className="glass rounded-2xl p-6">
                <div className="flex items-center gap-3 mb-3">
                  <div className="flex gap-0.5">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <span
                        key={i}
                        className={
                          i < review.rating
                            ? 'text-amber-400'
                            : 'text-white/20'
                        }
                      >
                        ★
                      </span>
                    ))}
                  </div>
                  <span className="font-semibold text-sm">
                    {review.user.name ?? 'Anonymous'}
                  </span>
                </div>
                {review.title && (
                  <h4 className="font-medium mb-1">{review.title}</h4>
                )}
                {review.body && (
                  <p className="text-white/60 text-sm">{review.body}</p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="glass rounded-2xl p-8 text-center text-white/40 text-sm">
            No reviews yet.
          </div>
        )}
      </div>

      {/* You May Also Like */}
      {related.length > 0 && (
        <div className="mt-16">
          <h2 className="text-2xl font-bold mb-6">You May Also Like</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-6">
            {related.map((p) => {
              const img = p.images?.[0]
              const relPrice = displayPrice(p)
              return (
                <Link
                  key={p.id}
                  href={`/products/${p.slug}`}
                  className="group glass rounded-2xl overflow-hidden card-hover"
                >
                  <div className="relative aspect-square bg-dark-800">
                    <Image
                      src={productImage(p)}
                      alt={img?.alt ?? p.name}
                      fill
                      sizes="(max-width: 768px) 50vw, 25vw"
                      className={`${isFallbackImage(p) ? 'object-contain p-4' : 'object-cover'} group-hover:scale-105 transition-transform duration-500`}
                    />
                  </div>
                  <div className="p-4">
                    {p.category && (
                      <p className="text-[10px] text-brand-400 uppercase tracking-wider mb-1">
                        {p.category.name}
                      </p>
                    )}
                    <h3 className="font-semibold text-white text-sm mb-1 line-clamp-2">{p.name}</h3>
                    <div className="flex items-baseline gap-2">
                      {relPrice !== null ? (
                        <span className="font-bold text-white">
                          {hasPriceRange(p) && <span className="text-[11px] font-normal text-white/40 uppercase tracking-wider mr-1">from</span>}
                          {formatPrice(relPrice)}
                        </span>
                      ) : (
                        <span className="text-xs text-white/40">Currently unavailable</span>
                      )}
                      {relPrice !== null && discountPercent(p.comparePrice, relPrice) !== null && p.comparePrice && (
                        <span className="text-xs text-white/40 line-through">
                          {formatPrice(p.comparePrice)}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
