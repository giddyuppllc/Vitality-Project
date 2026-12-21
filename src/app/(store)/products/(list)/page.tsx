import Link from 'next/link'
import { Sparkles, ArrowRight } from 'lucide-react'
import { ProductCard } from '@/components/store/product-card'
import { SortSelect } from '@/components/store/sort-select'
import type { Metadata } from 'next'
import { getActiveCategories, getProductListing } from '@/lib/catalog'

// Was missing: /products carried the homepage's title.
export const metadata: Metadata = { title: 'Products' }

interface Props {
  searchParams: Promise<{
    category?: string
    search?: string
    sort?: string
    min?: string
    max?: string
    stock?: string
    size?: string
  }>
}

export default async function ProductsPage({ searchParams }: Props) {
  const params = await searchParams
  const [listing, categories] = await Promise.all([
    getProductListing(params),
    getActiveCategories(),
  ])
  const { products, sizes, priceBounds, facets } = listing
  const filtered = facets.minCents !== null || facets.maxCents !== null || facets.inStock || !!facets.size
  // "Clear filters" keeps the category / search / sort the shopper chose.
  const clearHref = (() => {
    const p = new URLSearchParams()
    if (params.category) p.set('category', params.category)
    if (params.search) p.set('search', params.search)
    if (params.sort) p.set('sort', params.sort)
    const qs = p.toString()
    return `/products${qs ? `?${qs}` : ''}`
  })()
  const dollars = (c: number | null) => (c === null ? '' : String(c / 100))
  const inputCls =
    'w-full px-3 py-2 rounded-lg bg-dark-900 border border-white/10 text-sm text-white placeholder:text-white/30 focus:border-brand focus:outline-none'

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {/* Membership entry banner — keeps the join page one obvious click away
          without gating discovery behind it. */}
      <Link
        href="/membership"
        className="group block mb-8 glass rounded-2xl px-5 py-4 sm:px-6 sm:py-5 card-hover border border-brand-500/20"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-brand-400" />
            </div>
            <div>
              <p className="font-semibold text-white text-sm sm:text-base">
                Pay less on every order — become a member
              </p>
              <p className="text-xs sm:text-sm text-white/50">
                Permanent member pricing, free compounds every month, and first access to new drops.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm text-brand-400 group-hover:text-brand-300 font-medium shrink-0">
            See membership <ArrowRight className="w-4 h-4" />
          </span>
        </div>
      </Link>

      <div className="mb-6 lg:mb-10">
        <h1 className="text-3xl sm:text-4xl font-bold mb-2">Products</h1>
        <p className="text-white/40">
          Premium compounds for optimal performance
        </p>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
        {/* Category filter: a swipeable chip rail on phones and tablets, a
            sticky sidebar from lg up. */}
        <aside className="w-full lg:w-56 shrink-0">
          <nav aria-label="Categories" className="lg:hidden -mx-4 px-4 sm:-mx-6 sm:px-6 overflow-x-auto store-rail">
            <ul className="flex gap-2 w-max pb-1">
              {[{ id: 'all', slug: '', name: 'All Products' }, ...categories].map((cat) => {
                const on = cat.slug ? params.category === cat.slug : !params.category
                return (
                  <li key={cat.id}>
                    <a
                      href={cat.slug ? `/products?category=${cat.slug}` : '/products'}
                      aria-current={on ? 'page' : undefined}
                      className={`inline-flex items-center min-h-11 px-4 rounded-full border text-sm whitespace-nowrap transition-colors ${
                        on
                          ? 'border-brand-400/60 bg-brand-500/20 text-brand-200 shadow-[0_0_18px_-6px_rgba(98,112,242,0.9)]'
                          : 'border-white/10 bg-white/[0.03] text-white/70 hover:text-white hover:border-white/25'
                      }`}
                    >
                      {cat.name}
                    </a>
                  </li>
                )
              })}
            </ul>
          </nav>
          <div className="hidden lg:block glass rounded-2xl p-5 sticky top-[calc(var(--store-header-h,5rem)+1rem)]">
            <h2 className="font-semibold mb-4 text-sm uppercase tracking-wider text-white/60">
              Categories
            </h2>
            <nav className="space-y-1" aria-label="Categories">
              <a
                href="/products"
                aria-current={!params.category ? 'page' : undefined}
                className={`relative block px-3 py-2 rounded-lg text-sm transition-all duration-300 ${
                  !params.category
                    ? 'bg-brand-500/20 text-brand-300 shadow-[inset_2px_0_0_rgb(129,147,248)]'
                    : 'text-white/60 hover:text-white hover:bg-white/5 hover:translate-x-0.5'
                }`}
              >
                All Products
              </a>
              {categories.map((cat) => (
                <a
                  key={cat.id}
                  href={`/products?category=${cat.slug}`}
                  aria-current={params.category === cat.slug ? 'page' : undefined}
                  className={`relative block px-3 py-2 rounded-lg text-sm transition-all duration-300 ${
                    params.category === cat.slug
                      ? 'bg-brand-500/20 text-brand-300 shadow-[inset_2px_0_0_rgb(129,147,248)]'
                      : 'text-white/60 hover:text-white hover:bg-white/5 hover:translate-x-0.5'
                  }`}
                >
                  {cat.name}
                </a>
              ))}
            </nav>

            {/* Facets — a plain GET form, so filtering works without JavaScript
                and every filtered view has its own shareable URL. */}
            <form method="GET" action="/products" className="mt-6 pt-5 border-t border-white/10 space-y-4" aria-label="Filter products">
              {params.category && <input type="hidden" name="category" value={params.category} />}
              {params.search && <input type="hidden" name="search" value={params.search} />}
              {params.sort && <input type="hidden" name="sort" value={params.sort} />}
              <h3 className="font-semibold text-sm uppercase tracking-wider text-white/50">Filter</h3>

              <fieldset>
                <legend className="text-xs text-white/50 mb-2">Price (USD)</legend>
                <div className="flex items-center gap-2">
                  <label className="sr-only" htmlFor="facet-min">Minimum price</label>
                  <input
                    id="facet-min"
                    name="min"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="1"
                    defaultValue={dollars(facets.minCents)}
                    placeholder={priceBounds ? `$${Math.floor(priceBounds.min / 100)}` : 'Min'}
                    className={inputCls}
                  />
                  <span className="text-white/30 text-xs">to</span>
                  <label className="sr-only" htmlFor="facet-max">Maximum price</label>
                  <input
                    id="facet-max"
                    name="max"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="1"
                    defaultValue={dollars(facets.maxCents)}
                    placeholder={priceBounds ? `$${Math.ceil(priceBounds.max / 100)}` : 'Max'}
                    className={inputCls}
                  />
                </div>
              </fieldset>

              {sizes.length > 0 && (
                <div>
                  <label htmlFor="facet-size" className="text-xs text-white/50 block mb-2">Size</label>
                  <select id="facet-size" name="size" defaultValue={facets.size ?? ''} className={inputCls}>
                    <option value="">Any size</option>
                    {sizes.map((sz) => (
                      <option key={sz} value={sz}>{sz}</option>
                    ))}
                  </select>
                </div>
              )}

              <label className="flex items-center gap-2 text-sm text-white/70 cursor-pointer">
                <input type="checkbox" name="stock" value="1" defaultChecked={facets.inStock} className="h-4 w-4 accent-brand" />
                In stock only
              </label>

              <div className="flex items-center gap-3">
                <button type="submit" className="flex-1 px-3 py-2 rounded-lg bg-brand-500 hover:bg-brand-400 text-white text-sm font-medium transition-colors">
                  Apply
                </button>
                {filtered && (
                  <a href={clearHref} className="text-xs text-white/50 hover:text-white transition-colors">
                    Clear
                  </a>
                )}
              </div>
            </form>
          </div>
        </aside>

        {/* Products grid */}
        <div className="flex-1">
          {/* Sort bar */}
          <div className="flex items-center justify-between mb-6">
            <p className="text-white/60 text-sm tabular-nums" aria-live="polite">
              {products.length} product{products.length === 1 ? '' : 's'}
              {filtered ? ' match your filters' : ''}
            </p>
            <SortSelect current={params.sort ?? ''} />
          </div>

          {products.length === 0 ? (
            <div className="text-center py-24 text-white/30">
              <p className="text-lg">{filtered ? 'No products match these filters.' : 'No products found.'}</p>
              {filtered && (
                <a href={clearHref} className="inline-block mt-4 text-sm text-brand-400 hover:text-brand-300">
                  Clear filters
                </a>
              )}
            </div>
          ) : (
            <div className="store-grid grid grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-6">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
