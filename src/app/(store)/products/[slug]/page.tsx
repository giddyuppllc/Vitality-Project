import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { formatPrice } from '@/lib/utils'
import { AddToCartButton } from '@/components/store/add-to-cart-button'
import { WishlistButton } from '@/components/store/wishlist-button'
import { Badge } from '@/components/ui/badge'
import { Shield, Package, Zap } from 'lucide-react'
import type { Metadata } from 'next'
import { getRelatedProducts } from '@/lib/recommendations'
import { PairWithAntiInflammatory } from '@/components/store/pair-with-anti-inflammatory'
import { NoRefundsNotice } from '@/components/store/no-refunds-notice'
import { ProductCoaSection } from '@/components/store/product-coa-section'
import { displayPrice, highestPrice, hasPriceRange, discountPercent, sellableVariants } from '@/lib/display-price'
import { MemberPriceHeadline } from '@/components/store/member-price-headline'
import { productImage, isFallbackImage } from '@/lib/product-image'
import { getProductCoas, getProductDetail } from '@/lib/catalog'
import { ReviewAction } from '@/components/store/review-action'
import { SelectedSizeProvider } from '@/components/store/selected-size'
import { ProductGallery } from '@/components/store/product-gallery'
import { getBoughtTogether } from '@/lib/bought-together'
import { BoughtTogether, type BundleItem } from '@/components/store/bought-together'
import { RecentlyViewed, RecordRecentlyViewed } from '@/components/store/recently-viewed'
import { getReviewExtras, reviewPhotoUrl } from '@/lib/review-photos'
import { QA_RUO_NOTICE, getPublishedQuestions } from '@/lib/product-questions'
import { AskQuestionForm } from '@/components/store/ask-question-form'
import { BadgeCheck } from 'lucide-react'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'

interface Props {
  params: Promise<{ slug: string }>
}

// Catalogue data is cached and shared by every shopper (lib/catalog);
// cache() also dedupes the read between generateMetadata and the page.
const getProduct = cache((slug: string) => getProductDetail(slug))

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

  // Independent reads run together, from the shared catalogue cache. (Live
  // TTFB for a product page was ~5.3 s: some 40 database round trips.)
  const [related, coas, together, reviewExtras, questions] = await Promise.all([
    getRelatedProducts(product.id, 4),
    getProductCoas(product.slug, product.name),
    getBoughtTogether(product.id, 3),
    // Approved-review photos + verified-buyer flags, and published Q&A
    // (shared catalogue cache, like the reviews themselves).
    getReviewExtras(product.id),
    getPublishedQuestions(product.id),
  ])
  const verifiedReviews = new Set(reviewExtras.verified)
  // Public fields only go to the client component.
  const bundleItem = (p: { id: string; name: string; slug: string; price: number; images: { url: string }[]; variants: { id: string; name: string; price: number }[] }): BundleItem => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    price: p.price,
    image: p.images[0]?.url ?? null,
    variants: p.variants.map((v) => ({ id: v.id, name: v.name, price: v.price })),
  })

  const productJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.shortDesc || product.description?.slice(0, 500) || product.name,
    sku: sellableVariants(product.variants)[0]?.sku || product.id,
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
      <SelectedSizeProvider initial={sellableVariants(product.variants)[0]?.id ?? null}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
        {/* Images — the picked size's own photo swaps in when it has one */}
        <ProductGallery
          name={product.name}
          main={{ url: productImage(product, true), alt: mainImage?.alt ?? null }}
          thumbs={product.images}
          sizeImages={product.sizeImages}
        />

        {/* Info */}
        <div className="space-y-6">
          {product.category && (
            <Badge variant="info">{product.category.name}</Badge>
          )}

          {/* Title + save. The heart sits by the name (it used to squeeze the
              add-to-cart button onto two lines on phones). */}
          <div className="flex items-start justify-between gap-3">
            {/* SKU: the picked size's own, shown by the size picker (the
                product-level SKU is a leftover of the first size, e.g. VP-RETA-5). */}
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mb-2">{product.name}</h1>
            <WishlistButton
              product={{
                id: product.id,
                name: product.name,
                slug: product.slug,
                price: price ?? product.price,
                image: mainImage?.url,
              }}
              size="lg"
              className="shrink-0"
            />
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

          {/* Short description */}
          {product.shortDesc && (
            <p className="text-white/60 leading-relaxed">{product.shortDesc}</p>
          )}

          {/* Add to cart */}
          <div>
            <div>
              <AddToCartButton
                product={{
                  id: product.id,
                  name: product.name,
                  price: product.price,
                  memberPrice: product.memberPrice,
                  slug: product.slug,
                  image: mainImage?.url,
                  inventory: product.inventory,
                  variants: product.variants.map((v) => ({ ...v, image: product.sizeImages[v.id]?.url ?? null })),
                }}
              />
            </div>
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
              <div key={item.label} className="group flex flex-col items-center gap-2 text-center">
                <span className="store-icon w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center">
                  <item.icon className="w-5 h-5 text-brand-300" />
                </span>
                <span className="text-xs text-white/60">{item.label}</span>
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

      </SelectedSizeProvider>

      {/* Full description / "Product Details" section removed per owner request
          2026-06-08. Data is preserved in Product.description (still used for SEO
          meta + card fallbacks); restore by re-adding the block here. */}

      {/* Third-party lab reports (CoA) — only renders when this product has one */}
      <ProductCoaSection coas={coas} />

      {/* Bought together (real paid orders), else a labelled related pick */}
      {together.products.length > 0 && (
        <BoughtTogether current={bundleItem(product)} others={together.products.map(bundleItem)} source={together.source} />
      )}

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
          {/* Per-shopper ("you bought this"), so it streams in after the
              shared page instead of holding it up. */}
          <Suspense fallback={null}>
            <ReviewAction productId={product.id} slug={product.slug} />
          </Suspense>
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
                  {verifiedReviews.has(review.id) ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-300/90" title="Bought this product from us">
                      <BadgeCheck className="w-3.5 h-3.5" aria-hidden /> Verified buyer
                    </span>
                  ) : null}
                </div>
                {review.title && (
                  <h4 className="font-medium mb-1">{review.title}</h4>
                )}
                {review.body && (
                  <p className="text-white/60 text-sm">{review.body}</p>
                )}
                {reviewExtras.photos[review.id]?.length ? (
                  <div className="flex flex-wrap gap-2 mt-4">
                    {reviewExtras.photos[review.id].map((pid, i) => (
                      <a key={pid} href={reviewPhotoUrl(pid)} target="_blank" rel="noopener" className="block w-24 h-24 rounded-xl overflow-hidden border border-white/10 hover:border-brand-400/60 transition-colors">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={reviewPhotoUrl(pid)} alt={`Customer photo ${i + 1} from ${review.user.name ?? 'a reviewer'}`} loading="lazy" className="w-full h-full object-cover" />
                      </a>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="glass rounded-2xl p-8 text-center text-white/40 text-sm">
            No reviews yet.
          </div>
        )}
      </div>

      {/* Questions & answers: shopper questions, shown only once answered and published by us */}
      <section className="mt-12" aria-labelledby="qa-heading">
        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <h2 id="qa-heading" className="text-2xl font-bold">
            Questions &amp; answers{questions.length ? ` (${questions.length})` : ''}
          </h2>
        </div>
        {questions.length > 0 ? (
          <div className="space-y-4 mb-6">
            {questions.map((qa) => (
              <div key={qa.id} className="glass rounded-2xl p-6">
                <p className="font-medium"><span className="text-brand-400 mr-2" aria-hidden>Q.</span>{qa.question}</p>
                {qa.name ? <p className="text-xs text-white/35 mt-1">Asked by {qa.name}</p> : null}
                <p className="text-sm text-white/70 mt-3 whitespace-pre-wrap"><span className="text-emerald-400 font-medium mr-2" aria-hidden>A.</span>{qa.answer}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-white/40 mb-4">No questions answered yet.</p>
        )}
        <AskQuestionForm productId={product.id} notice={QA_RUO_NOTICE} />
      </section>

      {/* You May Also Like */}
      {related.length > 0 && (
        <div className="mt-16">
          <h2 className="text-2xl font-bold mb-6">You May Also Like</h2>
          <div className="store-grid grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-6">
            {related.map((p) => {
              const img = p.images?.[0]
              const relPrice = displayPrice(p)
              return (
                <Link
                  key={p.id}
                  href={`/products/${p.slug}`}
                  className="group glass rounded-2xl overflow-hidden card-hover"
                >
                  <div className="relative aspect-square bg-dark-800 overflow-hidden">
                    <Image
                      src={productImage(p)}
                      alt={img?.alt ?? p.name}
                      fill
                      sizes="(max-width: 768px) 50vw, 25vw"
                      className={`store-pan ${isFallbackImage(p) ? 'object-contain p-4' : 'object-cover'} group-hover:scale-105 transition-transform duration-700`}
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

      {/* This device's recently viewed products (ids in localStorage) */}
      <RecordRecentlyViewed productId={product.id} />
      <RecentlyViewed excludeIds={[product.id]} />
    </div>
  )
}
