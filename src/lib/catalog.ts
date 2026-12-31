import type { Category, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CATALOG_TAG, catalogCached } from '@/lib/catalog-cache'
import { registerWarmer } from '@/lib/data-cache'
import { displayPrice } from '@/lib/display-price'
import { indexDocs, rankProducts, type SearchDoc } from '@/lib/search'

/**
 * Public catalogue reads for the store pages.
 *
 * HOW
 * The whole sellable catalogue (ACTIVE products with their sizes, images,
 * category, approved reviews and CoAs) is read as ONE snapshot — a handful of
 * queries run in parallel — and kept in the catalogue cache
 * (lib/catalog-cache.ts) until any catalogue write invalidates it. Every page
 * then derives what it shows from that snapshot in memory. Before, each page
 * view made its own chain of queries (~40 one after another for a product
 * page); now a cold cache costs one parallel batch for the whole store, and a
 * warm one costs nothing.
 *
 * Every select is explicit: Product.cost (cost of goods) and ProductEconomics
 * never enter the snapshot or a customer page. (A product card used to
 * receive the whole Product row, cost included, in its client props.)
 * Free-text search ranks the same snapshot in memory (lib/search.ts:
 * typo-tolerant, synonyms, "did you mean").
 */

/** What a ProductCard renders — and nothing else (the card is a client component). */
export const CARD_SELECT = {
  id: true,
  name: true,
  slug: true,
  price: true,
  comparePrice: true,
  memberPrice: true,
  // Every image (with its size): a card shows the cheapest size's photo when
  // that size has one (cardImage below), else the first product photo.
  images: { orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { url: true, alt: true, position: true, variantId: true } },
  category: { select: { name: true, slug: true } },
  variants: { select: { id: true, name: true, price: true, inventory: true, memberPrice: true } },
} satisfies Prisma.ProductSelect

export type CardProductRow = Prisma.ProductGetPayload<{ select: typeof CARD_SELECT }>

/** Recommendation tiles (related products). */
export const TILE_SELECT = {
  id: true,
  name: true,
  slug: true,
  price: true,
  comparePrice: true,
  images: { orderBy: { position: 'asc' }, take: 1, select: { url: true, alt: true } },
  category: { select: { name: true, slug: true } },
  variants: { select: { id: true, name: true, price: true, inventory: true, memberPrice: true } },
} satisfies Prisma.ProductSelect

export type TileProduct = Prisma.ProductGetPayload<{ select: typeof TILE_SELECT }>

/** Product scalars a customer page may show. Deliberately no `cost`. */
const PUBLIC_PRODUCT_FIELDS = {
  id: true,
  name: true,
  slug: true,
  description: true,
  shortDesc: true,
  price: true,
  comparePrice: true,
  salePrice: true,
  memberPrice: true,
  sku: true,
  categoryId: true,
  inventory: true,
  trackInventory: true,
  status: true,
  featured: true,
  seoTitle: true,
  seoDesc: true,
  tags: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProductSelect

const VARIANT_FIELDS = { id: true, productId: true, name: true, sku: true, price: true, memberPrice: true, inventory: true, shipNote: true } satisfies Prisma.ProductVariantSelect
const IMAGE_FIELDS = { id: true, productId: true, variantId: true, url: true, alt: true, position: true } satisfies Prisma.ProductImageSelect
const REVIEW_FIELDS = {
  id: true,
  productId: true,
  userId: true,
  rating: true,
  title: true,
  body: true,
  createdAt: true,
} satisfies Prisma.ReviewSelect
const PRODUCT_COA_FIELDS = {
  id: true,
  productSlug: true,
  productName: true,
  variant: true,
  lotNumber: true,
  documentUrl: true,
  purity: true,
  testingLab: true,
  testDate: true,
} satisfies Prisma.CertificateOfAnalysisSelect

type ProductRow = Prisma.ProductGetPayload<{ select: typeof PUBLIC_PRODUCT_FIELDS }>
type VariantRow = Prisma.ProductVariantGetPayload<{ select: typeof VARIANT_FIELDS }>
type ImageRow = Prisma.ProductImageGetPayload<{ select: typeof IMAGE_FIELDS }>
type ReviewRow = Omit<Prisma.ReviewGetPayload<{ select: typeof REVIEW_FIELDS }>, 'userId'> & { user: { name: string | null } }
type CoaRow = Prisma.CertificateOfAnalysisGetPayload<{ select: typeof PRODUCT_COA_FIELDS }>

interface Snapshot {
  /** ACTIVE products, in the database's name order (its collation, not JS's). */
  products: ProductRow[]
  /** Every category, by name. */
  categories: Category[]
  /** Per product id: sizes cheapest first, images by position, approved reviews newest first. */
  variants: Record<string, VariantRow[]>
  images: Record<string, ImageRow[]>
  reviews: Record<string, ReviewRow[]>
  /** Every CoA, newest test first (the product page's order). */
  coas: CoaRow[]
}

const groupBy = <T extends { productId: string }>(rows: T[]) => {
  const out: Record<string, T[]> = {}
  for (const r of rows) (out[r.productId] ??= []).push(r)
  return out
}

/** The catalogue snapshot: one batch of parallel queries, shared (read-only) by every page. */
function snapshot(): Promise<Snapshot> {
  return catalogCached(
    'snapshot',
    async () => {
      const active = { product: { status: 'ACTIVE' as const } }
      const shownReviews = { approved: true, ...active }
      // Reviewer names in their own query, in parallel (a nested `user` select
      // would be a second round trip after the reviews). Name only.
      const [products, categories, variants, images, reviewRows, reviewers, coas] = await Promise.all([
        prisma.product.findMany({ where: { status: 'ACTIVE' }, select: PUBLIC_PRODUCT_FIELDS, orderBy: { name: 'asc' } }),
        // Admin order (/admin/categories), then by name.
        prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
        prisma.productVariant.findMany({ where: active, select: VARIANT_FIELDS, orderBy: [{ price: 'asc' }, { id: 'asc' }] }),
        prisma.productImage.findMany({ where: active, select: IMAGE_FIELDS, orderBy: [{ position: 'asc' }, { id: 'asc' }] }),
        prisma.review.findMany({ where: shownReviews, select: REVIEW_FIELDS, orderBy: { createdAt: 'desc' } }),
        prisma.user.findMany({ where: { reviews: { some: shownReviews } }, select: { id: true, name: true } }),
        prisma.certificateOfAnalysis.findMany({ select: PRODUCT_COA_FIELDS, orderBy: [{ testDate: 'desc' }, { createdAt: 'desc' }] }),
      ])
      const nameOf = new Map(reviewers.map((u) => [u.id, u.name]))
      const reviews = reviewRows.map(({ userId, ...r }) => ({ ...r, user: { name: nameOf.get(userId) ?? null } }))
      return {
        products,
        categories,
        variants: groupBy(variants),
        images: groupBy(images),
        reviews: groupBy(reviews),
        coas,
      }
    },
    { shared: true },
  )
}

// Reload the snapshot (and the unfiltered CoA list) in the background right
// after an admin save and at server start, so no visitor pays for it.
registerWarmer(CATALOG_TAG, 'catalog-snapshot', () => Promise.all([snapshot(), getCoaList('')]))

// ─── shapes ──────────────────────────────────────────────────────────────

/**
 * The one photo a card / tile shows: the cheapest sellable size's own photo
 * when it has one (the card's "from" price is that size), else the first
 * product-level photo, else the first photo at all. Images by position.
 */
export function cardImage<I extends { variantId: string | null }>(images: I[], variants: { id: string; price: number }[]): I | undefined {
  const cheapest = variants.filter((v) => v.price > 0).sort((a, b) => a.price - b.price)[0]
  return (cheapest && images.find((i) => i.variantId === cheapest.id)) || images.find((i) => !i.variantId) || images[0]
}

const card = (s: Snapshot, p: ProductRow): CardProductRow => {
  const cat = p.categoryId ? s.categories.find((c) => c.id === p.categoryId) : null
  const all = s.images[p.id] ?? []
  const img = cardImage(all, s.variants[p.id] ?? [])
  // A second, different photo (another size's vial, a product shot) is the
  // card's hover image. Cards read images[0] as THE photo; images[1] is optional.
  const alt = img ? all.find((i) => i.url !== img.url) : undefined
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    price: p.price,
    comparePrice: p.comparePrice,
    memberPrice: p.memberPrice,
    images: img
      ? [img, ...(alt ? [alt] : [])].map((i) => ({ url: i.url, alt: i.alt, position: i.position, variantId: i.variantId }))
      : [],
    category: cat ? { name: cat.name, slug: cat.slug } : null,
    variants: (s.variants[p.id] ?? []).map((v) => ({ id: v.id, name: v.name, price: v.price, inventory: v.inventory, memberPrice: v.memberPrice })),
  }
}

const tile = (s: Snapshot, p: ProductRow): TileProduct => {
  const c = card(s, p)
  return { ...c, images: c.images.map(({ url, alt }) => ({ url, alt })) } as TileProduct
}

const newestFirst = (a: ProductRow, b: ProductRow) => b.createdAt.getTime() - a.createdAt.getTime()
const featuredFirst = (a: ProductRow, b: ProductRow) => Number(b.featured) - Number(a.featured)

// ─── Home ────────────────────────────────────────────────────────────────

export async function getFeaturedProducts(): Promise<CardProductRow[]> {
  const s = await snapshot()
  return s.products
    .filter((p) => p.featured)
    .sort(newestFirst)
    .slice(0, 4)
    .map((p) => card(s, p))
}

// ─── /products ───────────────────────────────────────────────────────────

const SORTS = ['newest', 'name-asc', 'price-asc', 'price-desc'] as const
type Sort = (typeof SORTS)[number] | 'featured'

export interface ProductListQuery {
  category?: string
  search?: string
  sort?: string
  /** Price range in whole dollars (URL ?min= / ?max=), on the price a shopper pays for a size. */
  min?: string
  max?: string
  /** "1" = only products with a size in stock (?stock=1). */
  stock?: string
  /** A size name, e.g. "10 mg" (?size=). */
  size?: string
}

/** Facet filters parsed from the URL: bad values are ignored, never an error. */
export interface ProductFacets {
  minCents: number | null
  maxCents: number | null
  inStock: boolean
  size: string | null
}

export function parseFacets(q: ProductListQuery): ProductFacets {
  const dollars = (v: unknown) => {
    if (typeof v !== 'string' || !v.trim()) return null
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) : null
  }
  let minCents = dollars(q.min)
  let maxCents = dollars(q.max)
  if (minCents !== null && maxCents !== null && minCents > maxCents) [minCents, maxCents] = [maxCents, minCents]
  const size = typeof q.size === 'string' && q.size.trim() ? q.size.trim().slice(0, 60) : null
  return { minCents, maxCents, inStock: q.stock === '1' || q.stock === 'true', size }
}

const sizeKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * The buyable options of a card: each sellable size (price above $0), or the
 * product itself when it has no sizes. Stock follows the product page: a size
 * is in stock when its inventory is above zero (no sizes → product inventory).
 */
function buyableOptions(row: CardProductRow, productInventory: number) {
  if (row.variants.length === 0) {
    return row.price > 0 ? [{ size: null as string | null, price: row.price, inStock: productInventory > 0 }] : []
  }
  return row.variants.filter((v) => v.price > 0).map((v) => ({ size: v.name as string | null, price: v.price, inStock: v.inventory > 0 }))
}

/** True when ONE buyable option meets every active facet (price, size and stock together). */
export function matchesFacets(row: CardProductRow, productInventory: number, f: ProductFacets): boolean {
  if (f.minCents === null && f.maxCents === null && !f.inStock && !f.size) return true
  const want = f.size ? sizeKey(f.size) : null
  return buyableOptions(row, productInventory).some(
    (o) =>
      (f.minCents === null || o.price >= f.minCents) &&
      (f.maxCents === null || o.price <= f.maxCents) &&
      (!f.inStock || o.inStock) &&
      (want === null || (o.size !== null && sizeKey(o.size) === want)),
  )
}

/** Natural order for size names ("5 mg" before "10 mg"). */
const bySizeName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

export interface ProductListing {
  products: CardProductRow[]
  /** Sizes sold among the products in view before the facets were applied. */
  sizes: string[]
  /** Lowest / highest buyable price among those products, in cents (null when none). */
  priceBounds: { min: number; max: number } | null
  facets: ProductFacets
}

/** Price sorts use the price shoppers see (lib/display-price); unavailable products last. */
function sortByShownPrice<T extends { price: number; variants?: { price: number }[] | null }>(rows: T[], sort: Sort): T[] {
  if (sort !== 'price-asc' && sort !== 'price-desc') return rows
  // Sorting on the Product.price column ordered the grid by a stale number —
  // e.g. Selank ($74 on its card) sorted as $45.
  const dir = sort === 'price-asc' ? 1 : -1
  return rows.slice().sort((a, b) => {
    const pa = displayPrice(a)
    const pb = displayPrice(b)
    if (pa === null && pb === null) return 0
    if (pa === null) return 1
    if (pb === null) return -1
    return (pa - pb) * dir
  })
}

/** The search index over the snapshot (public fields only), rebuilt with it. */
function searchIndex() {
  return catalogCached(
    'search-index',
    async () => {
      const s = await snapshot()
      const docs: SearchDoc[] = s.products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        tags: p.tags,
        category: p.categoryId ? s.categories.find((c) => c.id === p.categoryId)?.name ?? null : null,
        shortDesc: p.shortDesc,
        description: p.description,
        sizes: (s.variants[p.id] ?? []).map((v) => ({ name: v.name, sku: v.sku })),
        featured: p.featured,
      }))
      return { docs, index: indexDocs(docs) }
    },
    { shared: true },
  )
}

/**
 * The /products grid plus its facets: category / search / sort as before,
 * then the price, stock and size filters from the URL, applied on the server.
 * The size list and price bounds describe the products in view BEFORE the
 * facets, so a shopper can always widen a filter again.
 */
export async function getProductListing(q: ProductListQuery): Promise<ProductListing> {
  const [rows, s] = await Promise.all([getProductList(q), snapshot()])
  const inventory = new Map(s.products.map((p) => [p.id, p.inventory]))
  const facets = parseFacets(q)
  const sizes = new Map<string, string>()
  let lo = Infinity
  let hi = -Infinity
  for (const r of rows) {
    for (const o of buyableOptions(r, inventory.get(r.id) ?? 0)) {
      if (o.size && !sizes.has(sizeKey(o.size))) sizes.set(sizeKey(o.size), o.size.trim())
      lo = Math.min(lo, o.price)
      hi = Math.max(hi, o.price)
    }
  }
  return {
    products: rows.filter((r) => matchesFacets(r, inventory.get(r.id) ?? 0, facets)),
    sizes: [...sizes.values()].sort(bySizeName),
    priceBounds: Number.isFinite(lo) ? { min: lo, max: hi } : null,
    facets,
  }
}

export interface CatalogSearchResult {
  products: CardProductRow[]
  /** Every hit needed a typo correction (or nothing matched). */
  weak: boolean
  /** A corrected query from real catalogue words, when the query looks misspelt. */
  didYouMean: string | null
}

/**
 * Free-text search over the active catalogue, best match first
 * (lib/search.ts rankProducts). Optional category filter.
 */
export async function searchCatalog(query: string, opts: { category?: string; limit?: number } = {}): Promise<CatalogSearchResult> {
  const [s, idx] = await Promise.all([snapshot(), searchIndex()])
  const r = rankProducts(idx.docs, query, idx.index)
  const byId = new Map(s.products.map((p) => [p.id, p]))
  const cat = opts.category ? s.categories.find((c) => c.slug === opts.category) : null
  let rows = r.hits.map((h) => byId.get(h.id)).filter((p): p is ProductRow => !!p)
  if (opts.category) rows = cat ? rows.filter((p) => p.categoryId === cat.id) : []
  if (opts.limit) rows = rows.slice(0, opts.limit)
  return { products: rows.map((p) => card(s, p)), weak: r.weak, didYouMean: r.didYouMean }
}

async function searchProductList(category: string | undefined, search: string, sort: Sort) {
  const { products } = await searchCatalog(search, { category })
  // 'featured' (the default) keeps best-match order for a search.
  if (sort === 'newest') {
    const created = new Map((await snapshot()).products.map((p) => [p.id, p.createdAt.getTime()]))
    return products.slice().sort((a, b) => (created.get(b.id) ?? 0) - (created.get(a.id) ?? 0))
  }
  if (sort === 'name-asc') return products.slice().sort((a, b) => a.name.localeCompare(b.name))
  return sortByShownPrice(products, sort)
}

/** The /products grid: browse by category and sort from the snapshot; free-text search ranked by lib/search.ts. */
export async function getProductList(q: ProductListQuery): Promise<CardProductRow[]> {
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
  const sort: Sort = (SORTS as readonly string[]).includes(str(q.sort) ?? '') ? (q.sort as Sort) : 'featured'
  const category = str(q.category)
  const search = str(q.search)
  if (search) return searchProductList(category, search, sort)

  const s = await snapshot()
  let rows = s.products.slice() // name order
  if (category) {
    const cat = s.categories.find((c) => c.slug === category)
    rows = cat ? rows.filter((p) => p.categoryId === cat.id) : []
  }
  if (sort === 'newest') rows.sort(newestFirst)
  else if (sort !== 'name-asc') rows.sort(featuredFirst) // stable: featured first, then by name
  return sortByShownPrice(
    rows.map((p) => card(s, p)),
    sort,
  )
}

/**
 * Categories with something on sale. Five live categories (Stacks,
 * Metabolism, Oral Capsules, Topicals & Serums, Weight Loss) had no ACTIVE
 * products and led to "No products found."
 */
export async function getActiveCategories(): Promise<Category[]> {
  const s = await snapshot()
  const used = new Set(s.products.map((p) => p.categoryId))
  // Hidden categories (admin switch) stay out of menus, filters and /shop;
  // their own page still opens by link.
  return s.categories.filter((c) => used.has(c.id) && !c.hidden).map((c) => ({ ...c }))
}

/**
 * The store's Shop menu and footer: categories with an active product, as
 * { slug, name }, by name. "stacks" is left out — the menu links /stacks
 * itself, just above the categories.
 */
export async function getShopNavCategories(): Promise<{ slug: string; name: string }[]> {
  return (await getActiveCategories()).filter((c) => c.slug !== 'stacks').map((c) => ({ slug: c.slug, name: c.name }))
}

/**
 * /shop: categories with an ACTIVE product, by name, with how many — from the
 * snapshot (the page used to run its own count query on every view).
 */
export async function getShopCategoryCards(): Promise<Array<Pick<Category, 'id' | 'name' | 'slug' | 'description' | 'image'> & { productCount: number }>> {
  const s = await snapshot()
  const counts = new Map<string, number>()
  for (const p of s.products) if (p.categoryId) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1)
  return s.categories
    .filter((c) => counts.has(c.id) && !c.hidden)
    .map((c) => ({ id: c.id, name: c.name, slug: c.slug, description: c.description, image: c.image, productCount: counts.get(c.id)! }))
}

// ─── /products/[slug] ────────────────────────────────────────────────────

export async function getProductDetail(slug: string) {
  const s = await snapshot()
  const p = s.products.find((x) => x.slug === slug)
  if (!p) return null
  const cat = p.categoryId ? s.categories.find((c) => c.id === p.categoryId) : null
  const all = s.images[p.id] ?? []
  // The gallery: product-level photos (a size's own photo swaps in when that
  // size is picked — sizeImages). A product whose only photos belong to
  // sizes still shows them.
  const productLevel = all.filter((i) => !i.variantId)
  const sizeImages: Record<string, { url: string; alt: string | null }> = {}
  for (const i of all) if (i.variantId && !sizeImages[i.variantId]) sizeImages[i.variantId] = { url: i.url, alt: i.alt }
  return {
    ...p,
    tags: [...p.tags],
    images: (productLevel.length ? productLevel : all).map(({ id, url, alt, position }) => ({ id, url, alt, position })),
    sizeImages,
    category: cat ? { id: cat.id, name: cat.name, slug: cat.slug } : null,
    variants: (s.variants[p.id] ?? []).map((v) => ({ ...v })),
    reviews: (s.reviews[p.id] ?? []).slice(0, 10).map(({ productId: _p, ...r }) => ({ ...r, user: { name: r.user.name } })),
  }
}

/**
 * Lab reports for a product. CoAs are keyed to a product by `productSlug`
 * (the clean link) or, for records uploaded with just a free-text name, by a
 * case-insensitive `productName` match. Newest test first.
 */
export async function getProductCoas(slug: string, name: string) {
  const s = await snapshot()
  const lname = name.toLowerCase()
  return s.coas
    .filter((c) => c.productSlug === slug || c.productName.toLowerCase() === lname)
    .slice(0, 12)
    .map(({ id, variant, lotNumber, documentUrl, purity, testingLab, testDate }) => ({ id, variant, lotNumber, documentUrl, purity, testingLab, testDate }))
}

/**
 * Products in the same category, then the rest — featured first, newest
 * first — excluding the product itself. (lib/recommendations)
 */
export async function getRelatedTiles(productId: string, limit = 4): Promise<TileProduct[]> {
  const s = await snapshot()
  const target = s.products.find((p) => p.id === productId)
  if (!target) return []
  const order = (a: ProductRow, b: ProductRow) => featuredFirst(a, b) || newestFirst(a, b)
  const others = s.products.filter((p) => p.id !== productId)
  const same = target.categoryId ? others.filter((p) => p.categoryId === target.categoryId).sort(order).slice(0, limit) : []
  const picked = new Set(same.map((p) => p.id))
  const extra = others.filter((p) => !picked.has(p.id)).sort(order).slice(0, limit - same.length)
  return [...same, ...extra].map((p) => tile(s, p))
}

/** Tiles for ACTIVE products among `ids`, in the order given (unknown / inactive ids dropped). */
export async function getTilesByIds(ids: string[]): Promise<TileProduct[]> {
  const s = await snapshot()
  const byId = new Map(s.products.map((p) => [p.id, p]))
  return ids.map((id) => byId.get(id)).filter((p): p is ProductRow => !!p).map((p) => tile(s, p))
}

/** ACTIVE products among `slugs`, for the "Pairs With This Compound" panel. */
export async function getPairProducts(slugs: string[]) {
  const s = await snapshot()
  return s.products
    .filter((p) => slugs.includes(p.slug))
    .map((p) => {
      const img = cardImage(s.images[p.id] ?? [], s.variants[p.id] ?? [])
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        shortDesc: p.shortDesc,
        price: p.price,
        images: img ? [{ url: img.url, alt: img.alt }] : [],
        variants: (s.variants[p.id] ?? []).map((v) => ({ price: v.price })),
      }
    })
}

// ─── /shop/[category] ────────────────────────────────────────────────────

export async function getCategoryWithProducts(slug: string) {
  const s = await snapshot()
  const cat = s.categories.find((c) => c.slug === slug)
  if (!cat) return null
  return { ...cat, products: s.products.filter((p) => p.categoryId === cat.id).map((p) => card(s, p)) }
}

// ─── stacks · .vip peptide picks ─────────────────────────────────────────

/** ACTIVE products among `slugs` with their sellable (above $0) sizes, cheapest first. */
export async function getProductsBySlugs(slugs: string[]) {
  const s = await snapshot()
  return s.products
    .filter((p) => slugs.includes(p.slug))
    .map((p) => {
      const cat = p.categoryId ? s.categories.find((c) => c.id === p.categoryId) : null
      const img = cardImage(s.images[p.id] ?? [], s.variants[p.id] ?? [])
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        price: p.price,
        memberPrice: p.memberPrice,
        image: img ? img.url : null,
        category: cat ? { slug: cat.slug, name: cat.name } : null,
        /** Every size, cheapest first (a $0 size is not sellable — filter with lib/display-price). */
        variants: (s.variants[p.id] ?? []).map((v) => ({ id: v.id, name: v.name, price: v.price, memberPrice: v.memberPrice, inventory: v.inventory })),
      }
    })
}

// ─── /coa ────────────────────────────────────────────────────────────────

const COA_LIST_SELECT = {
  id: true,
  productName: true,
  productSlug: true,
  variant: true,
  lotNumber: true,
  documentUrl: true,
  fileName: true,
  testDate: true,
  expiryDate: true,
  purity: true,
  testingLab: true,
  createdAt: true,
} satisfies Prisma.CertificateOfAnalysisSelect

async function queryCoaList(q: string) {
  const where: Prisma.CertificateOfAnalysisWhereInput = q
    ? {
        OR: [
          { productName: { contains: q, mode: 'insensitive' } },
          { productSlug: { contains: q, mode: 'insensitive' } },
          { lotNumber: { contains: q, mode: 'insensitive' } },
          { variant: { contains: q, mode: 'insensitive' } },
        ],
      }
    : {}
  const [records, s] = await Promise.all([
    prisma.certificateOfAnalysis.findMany({
      where,
      select: COA_LIST_SELECT,
      orderBy: [{ productName: 'asc' }, { createdAt: 'desc' }],
      take: 200,
    }),
    snapshot(),
  ])
  // "View product" only for products actually on sale. CoAs are kept for
  // compounds no longer stocked; on live, 10 of these links (GHRP-2,
  // Melanotan-2, Sermorelin, L-Carnitine ...) went to 404 pages.
  const linked = new Set(records.map((r) => r.productSlug).filter((x): x is string => !!x))
  const activeSlugs = s.products.filter((p) => linked.has(p.slug)).map((p) => p.slug)
  return { records, activeSlugs }
}

/** The public CoA list. The unfiltered list is cached; searches are not. */
export function getCoaList(q: string) {
  if (q) return queryCoaList(q)
  return catalogCached('coa:list', () => queryCoaList(''))
}
