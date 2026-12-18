import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { catalogCached } from '@/lib/catalog-cache'
import { displayPrice } from '@/lib/display-price'

/**
 * Public catalogue reads for the store pages, cached (lib/catalog-cache.ts).
 *
 * Every select here is explicit: Product.cost (cost of goods) and
 * ProductEconomics never enter a cached entry or a customer page. (A product
 * card used to receive the whole Product row, cost included, in its client
 * props.)
 */

/** What a ProductCard renders — and nothing else (the card is a client component). */
export const CARD_SELECT = {
  id: true,
  name: true,
  slug: true,
  price: true,
  comparePrice: true,
  memberPrice: true,
  images: { orderBy: { position: 'asc' }, take: 1, select: { url: true, alt: true, position: true } },
  category: { select: { name: true, slug: true } },
  variants: { select: { id: true, name: true, price: true, inventory: true, memberPrice: true } },
} satisfies Prisma.ProductSelect

export type CardProductRow = Prisma.ProductGetPayload<{ select: typeof CARD_SELECT }>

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

// ─── Home ────────────────────────────────────────────────────────────────

export function getFeaturedProducts() {
  return catalogCached('featured', () =>
    prisma.product.findMany({
      where: { featured: true, status: 'ACTIVE' },
      select: CARD_SELECT,
      take: 4,
      orderBy: { createdAt: 'desc' },
    }),
  )
}

// ─── /products ───────────────────────────────────────────────────────────

const SORTS = ['newest', 'name-asc', 'price-asc', 'price-desc'] as const
type Sort = (typeof SORTS)[number] | 'featured'

export interface ProductListQuery {
  category?: string
  search?: string
  sort?: string
}

async function queryProductList(category: string | undefined, search: string | undefined, sort: Sort) {
  const where: Prisma.ProductWhereInput = { status: 'ACTIVE' }
  if (category) where.category = { slug: category }
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
      { tags: { has: search } },
    ]
  }
  // Price sorts are applied after the query, on the price shoppers see
  // (lib/display-price). Sorting on the Product.price column ordered the grid
  // by a stale number — e.g. Selank ($74 on its card) sorted as $45.
  const orderBy: Prisma.ProductOrderByWithRelationInput =
    sort === 'newest' ? { createdAt: 'desc' } : sort === 'name-asc' ? { name: 'asc' } : { featured: 'desc' }

  const products = await prisma.product.findMany({ where, select: CARD_SELECT, orderBy })

  if (sort === 'price-asc' || sort === 'price-desc') {
    const dir = sort === 'price-asc' ? 1 : -1
    // Unavailable products (no sellable price) always sort last.
    return products.slice().sort((a, b) => {
      const pa = displayPrice(a)
      const pb = displayPrice(b)
      if (pa === null && pb === null) return 0
      if (pa === null) return 1
      if (pb === null) return -1
      return (pa - pb) * dir
    })
  }
  return products
}

/**
 * The /products grid. Browsing (category × sort) is cached; free-text search
 * is not (unbounded keys) and reads the database directly.
 */
export function getProductList(q: ProductListQuery) {
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
  const sort: Sort = (SORTS as readonly string[]).includes(str(q.sort) ?? '') ? (q.sort as Sort) : 'featured'
  const category = str(q.category)
  const search = str(q.search)
  if (search) return queryProductList(category, search, sort)
  return catalogCached(`list:${category ?? ''}:${sort}`, () => queryProductList(category, undefined, sort))
}

/**
 * Categories with something on sale. Five live categories (Stacks,
 * Metabolism, Oral Capsules, Topicals & Serums, Weight Loss) had no ACTIVE
 * products and led to "No products found."
 */
export function getActiveCategories() {
  return catalogCached('categories:active', () =>
    prisma.category.findMany({
      where: { products: { some: { status: 'ACTIVE' } } },
      orderBy: { name: 'asc' },
    }),
  )
}

// ─── /products/[slug] ────────────────────────────────────────────────────

export function getProductDetail(slug: string) {
  return catalogCached(`product:${slug}`, () =>
    prisma.product.findUnique({
      where: { slug, status: 'ACTIVE' },
      select: {
        ...PUBLIC_PRODUCT_FIELDS,
        images: { orderBy: { position: 'asc' }, select: { id: true, url: true, alt: true, position: true } },
        category: { select: { id: true, name: true, slug: true } },
        variants: {
          orderBy: { price: 'asc' },
          select: { id: true, productId: true, name: true, sku: true, price: true, memberPrice: true, inventory: true },
        },
        reviews: {
          where: { approved: true },
          select: { id: true, rating: true, title: true, body: true, createdAt: true, user: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    }),
  )
}

/**
 * Lab reports for a product. CoAs are keyed to a product by `productSlug`
 * (the clean link) or, for records uploaded with just a free-text name, by a
 * case-insensitive `productName` match. Newest test first.
 */
export function getProductCoas(slug: string, name: string) {
  return catalogCached(`coas:${slug}:${name}`, () =>
    prisma.certificateOfAnalysis.findMany({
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
    }),
  )
}

/** Recommendation tiles (related products, pair-with). */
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

const PAIR_SLUGS = ['bpc-157-5mg', 'tb-500-5mg']

/** BPC-157 + TB-500 for the "Pairs With This Compound" panel. */
export function getPairProducts() {
  return catalogCached('pair', () =>
    prisma.product.findMany({
      where: { slug: { in: PAIR_SLUGS }, status: 'ACTIVE' },
      select: {
        id: true,
        name: true,
        slug: true,
        shortDesc: true,
        price: true,
        images: { orderBy: { position: 'asc' }, take: 1, select: { url: true, alt: true } },
        variants: { select: { price: true } },
      },
    }),
  )
}

// ─── /shop/[category] ────────────────────────────────────────────────────

export function getCategoryWithProducts(slug: string) {
  return catalogCached(`category:${slug}`, () =>
    prisma.category.findUnique({
      where: { slug },
      include: {
        products: {
          where: { status: 'ACTIVE' },
          select: CARD_SELECT,
          orderBy: { name: 'asc' },
        },
      },
    }),
  )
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
  const records = await prisma.certificateOfAnalysis.findMany({
    where,
    select: COA_LIST_SELECT,
    orderBy: [{ productName: 'asc' }, { createdAt: 'desc' }],
    take: 200,
  })
  // "View product" only for products actually on sale. CoAs are kept for
  // compounds no longer stocked; on live, 10 of these links (GHRP-2,
  // Melanotan-2, Sermorelin, L-Carnitine ...) went to 404 pages.
  const linkedSlugs = [...new Set(records.map((r) => r.productSlug).filter((s): s is string => !!s))]
  const activeSlugs = linkedSlugs.length
    ? (
        await prisma.product.findMany({
          where: { slug: { in: linkedSlugs }, status: 'ACTIVE' },
          select: { slug: true },
        })
      ).map((p) => p.slug)
    : []
  return { records, activeSlugs }
}

/** The public CoA list. The unfiltered list is cached; searches are not. */
export function getCoaList(q: string) {
  if (q) return queryCoaList(q)
  return catalogCached('coa:list', () => queryCoaList(''))
}
