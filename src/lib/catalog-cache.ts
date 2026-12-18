import { cached, invalidateTags } from '@/lib/data-cache'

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
 *   /api/admin/reviews/[id] · /api/reviews · /api/membership/subscribe
 *   lib/vip/training-invoice.ts
 *
 * Never put anything per-user in here (lib/data-cache.ts rules). Never select
 * Product.cost or ProductEconomics into an entry.
 */
export const CATALOG_TAG = 'catalog'

/** Backstop only: writes through the app invalidate at once. */
const CATALOG_TTL_MS = 60_000

export function catalogCached<T>(key: string, load: () => Promise<T>): Promise<T> {
  return cached(`catalog:${key}`, [CATALOG_TAG], CATALOG_TTL_MS, load)
}

/** Call after ANY write to products, sizes, prices, stock, images, categories, reviews or CoAs. */
export function revalidateCatalog(): void {
  invalidateTags(CATALOG_TAG)
}
