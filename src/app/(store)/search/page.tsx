import Link from 'next/link'
import { publicProductProps } from '@/lib/public-product'
import { ProductCard } from '@/components/store/product-card'
import { SearchBar } from '@/components/store/search-bar'
import { searchCatalog, type CatalogSearchResult } from '@/lib/catalog'

export const dynamic = 'force-dynamic'

// Internal search results are not landing pages (and every ?q= was a new
// indexable URL under the homepage's title).
export const metadata = {
  title: 'Search',
  robots: { index: false, follow: true },
}

interface Props {
  searchParams: Promise<{ q?: string }>
}

export default async function SearchPage({ searchParams }: Props) {
  const { q = '' } = await searchParams
  const term = (typeof q === 'string' ? q : '').trim().slice(0, 100)

  // Best match first; typo-tolerant (lib/search.ts).
  const result: CatalogSearchResult = term ? await searchCatalog(term) : { products: [], weak: false, didYouMean: null }
  const { products, didYouMean } = result

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="mb-8 max-w-2xl mx-auto">
        <h1 className="text-3xl font-bold mb-4 text-center">Search</h1>
        <SearchBar variant="full" autoFocus defaultValue={term} />
      </div>

      {term && didYouMean && (
        <p className="mb-3 text-sm text-white/70" data-testid="did-you-mean">
          Did you mean{' '}
          <Link href={`/search?q=${encodeURIComponent(didYouMean)}`} className="font-semibold text-brand-400 hover:text-brand-300 underline underline-offset-2">
            {didYouMean}
          </Link>
          ?
        </p>
      )}

      {term && (
        <p className="text-white/50 text-sm mb-6" aria-live="polite">
          {products.length} result{products.length === 1 ? '' : 's'} for &quot;{term}&quot;
          {result.weak && products.length > 0 ? ' (closest matches)' : ''}
        </p>
      )}

      {term && products.length === 0 ? (
        <div className="text-center py-16 text-white/40">
          <p>No products match your search.</p>
          <p className="mt-2 text-sm">
            Try a shorter name, or <Link href="/products" className="text-brand-400 hover:text-brand-300">browse every product</Link>.
          </p>
        </div>
      ) : (
        <div className="store-grid grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-6">
          {products.map((p) => (
            <ProductCard key={p.id} product={publicProductProps(p)} />
          ))}
        </div>
      )}
    </div>
  )
}
