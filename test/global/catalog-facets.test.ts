import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { getProductListing, parseFacets } from '@/lib/catalog'

/** /products facets: price range, size and in-stock, server-side, with category/search/sort. */
const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('catalogue facets', () => {
  const cat = `zz-facets-${uniq()}`
  const tag = `zzfacet${uniq()}`
  let cheap: { id: string }, sized: { id: string }, pricey: { id: string }
  beforeAll(async () => {
    const c = await prisma.category.create({ data: { name: `ZZ Facets ${cat}`, slug: cat } })
    const mk = (name: string, price: number, inventory = 0) =>
      prisma.product.create({ data: { name: `ZZ ${name} ${tag}`, slug: `zz-${name}-${uniq()}`, description: tag, price, inventory, status: 'ACTIVE', categoryId: c.id, tags: [tag] } })
    cheap = await mk('cheap', 2000, 5) // no sizes, in stock
    sized = await mk('sized', 1)
    await prisma.productVariant.create({ data: { productId: sized.id, name: '5 mg', price: 3000, inventory: 0 } })
    await prisma.productVariant.create({ data: { productId: sized.id, name: '10 mg', price: 6000, inventory: 3 } })
    await prisma.productVariant.create({ data: { productId: sized.id, name: '20 mg', price: 0, inventory: 9 } }) // unsellable
    pricey = await mk('pricey', 1)
    await prisma.productVariant.create({ data: { productId: pricey.id, name: '10 mg', price: 15000, inventory: 0 } })
  })

  afterAll(async () => {
    // Shared DB: take the fixtures off sale so other files' listings aren't crowded.
    await prisma.product.updateMany({ where: { tags: { has: tag } }, data: { status: 'ARCHIVED' } })
  })

  const ids = (l: Awaited<ReturnType<typeof getProductListing>>) => l.products.map((p) => p.id).sort()

  it('no facets: everything in the category, with sizes and price bounds from sellable options', async () => {
    const l = await getProductListing({ category: cat })
    expect(ids(l)).toEqual([cheap.id, sized.id, pricey.id].sort())
    expect(l.sizes).toEqual(['5 mg', '10 mg'])
    expect(l.priceBounds).toEqual({ min: 2000, max: 15000 })
  })

  it('price range matches any sellable size within it', async () => {
    expect(ids(await getProductListing({ category: cat, min: '25', max: '70' }))).toEqual([sized.id])
    expect(ids(await getProductListing({ category: cat, max: '20' }))).toEqual([cheap.id])
    // reversed bounds are swapped, garbage ignored
    expect(ids(await getProductListing({ category: cat, min: '70', max: '25' }))).toEqual([sized.id])
    expect(ids(await getProductListing({ category: cat, min: 'abc' })).length).toBe(3)
  })

  it('size and stock apply to the SAME size', async () => {
    expect(ids(await getProductListing({ category: cat, size: '10 MG' }))).toEqual([sized.id, pricey.id].sort())
    expect(ids(await getProductListing({ category: cat, size: '10 mg', stock: '1' }))).toEqual([sized.id])
    expect(ids(await getProductListing({ category: cat, size: '5 mg', stock: '1' }))).toEqual([])
    // an unsellable ($0) size never matches
    expect(ids(await getProductListing({ category: cat, size: '20 mg' }))).toEqual([])
    expect(ids(await getProductListing({ category: cat, stock: '1' }))).toEqual([cheap.id, sized.id].sort())
  })

  it('works with search and sort', async () => {
    const l = await getProductListing({ search: tag, sort: 'price-desc', min: '20' })
    expect(l.products.map((p) => p.id)).toEqual([pricey.id, sized.id, cheap.id])
  })

  it('parses facets safely', () => {
    expect(parseFacets({ min: '-5', max: '1e9', stock: 'yes', size: '  ' })).toEqual({ minCents: null, maxCents: null, inStock: false, size: null })
    expect(parseFacets({ min: '12.5', stock: '1', size: ' 5 mg ' })).toEqual({ minCents: 1250, maxCents: null, inStock: true, size: '5 mg' })
  })
})
