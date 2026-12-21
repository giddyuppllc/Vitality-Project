import Link from 'next/link'
import { Sparkles, ArrowRight } from 'lucide-react'
import { ProductCard } from '@/components/store/product-card'
import { SortSelect } from '@/components/store/sort-select'
import type { Metadata } from 'next'
import { getActiveCategories, getProductList } from '@/lib/catalog'

// Was missing: /products carried the homepage's title.
export const metadata: Metadata = { title: 'Products' }

interface Props {
  searchParams: Promise<{
    category?: string
    search?: string
    sort?: string
  }>
}

export default async function ProductsPage({ searchParams }: Props) {
  const params = await searchParams
  const [products, categories] = await Promise.all([
    getProductList(params),
    getActiveCategories(),
  ])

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
          </div>
        </aside>

        {/* Products grid */}
        <div className="flex-1">
          {/* Sort bar */}
          <div className="flex items-center justify-between mb-6">
            <p className="text-white/60 text-sm tabular-nums">{products.length} products</p>
            <SortSelect current={params.sort ?? ''} />
          </div>

          {products.length === 0 ? (
            <div className="text-center py-24 text-white/30">
              <p className="text-lg">No products found.</p>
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
