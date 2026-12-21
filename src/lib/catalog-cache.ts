import { cached, invalidateTags, type CachedOptions } from '@/lib/data-cache'
import { purgeEdgeHtml } from '@/lib/cloudflare-purge'

/**
 * The store catalogue cache: products, sizes, prices (regular + member),
 * stock, images, categories, approved reviews and CoAs — public data that is
 * the same for every shopper. Reads go through catalogCached(); every write to
 * any of it calls revalidateCatalog() (see the list in docs below), after
 * which the next page view reads the database again.
 *
 * Writers (all call revalidateCatalog):
 *   lib/products.ts setProductStatus · lib/product-stock.ts syncProductInventory
 *   lib/product-images.ts resyncProductImages · lib/inventory.ts decrementStock
 *   lib/admin/pricing-grid.ts applyPricing (/api/admin/pricing, /pricing/import)
 *   /api/admin/products (+ [id], bulk, variants, images) · /api/admin/coa (+ [id])
 *   /api/admin/reviews/[id]
 *
 * Never put anything per-user in here (lib/data-cache.ts rules). Never select
 * Product.cost or ProductEconomics into an entry.
 */
export const CATALOG_TAG = 'catalog'

/**
 * Backstop only — every write through the app invalidates at once. This
 * bounds how long a change made OUTSIDE the app (SQL by hand, a script on
 * the box) can go unseen. Reloading is one batch of parallel queries for the
 * whole catalogue (lib/catalog snapshot), paid by one visitor.
 */
const CATALOG_TTL_MS = 5 * 60_000
/**
 * After the TTL the last snapshot is still served for up to a day while ONE
 * background reload runs (lib/data-cache staleMs), so on a quiet store the
 * next visitor never waits on the database. App writes invalidate at once and
 * are never served stale.
 */
const CATALOG_STALE_MS = 24 * 60 * 60_000

export function catalogCached<T>(key: string, load: () => Promise<T>, opts: Pick<CachedOptions, 'shared'> = {}): Promise<T> {
  return cached(`catalog:${key}`, [CATALOG_TAG], CATALOG_TTL_MS, load, { ...opts, staleMs: CATALOG_STALE_MS })
}

/**
 * Call after ANY write to products, sizes, prices, stock, images, categories,
 * reviews or CoAs. Also drops the store's pages from the Cloudflare edge
 * (lib/cloudflare-purge purgeEdgeHtml — debounced, a no-op when not configured).
 */
export function revalidateCatalog(): void {
  invalidateTags(CATALOG_TAG)
  purgeEdgeHtml('catalog')
}
