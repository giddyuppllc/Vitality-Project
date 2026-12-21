import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { PUBLIC_PRODUCT_SELECT, parseLimit } from '@/lib/public-product'
import { searchCatalog } from '@/lib/catalog'

export const dynamic = 'force-dynamic'

/**
 * GET ?q=&limit= — active products for a free-text query, best match first
 * (typo-tolerant, lib/search.ts). Public fields only.
 *
 * Default response: an array of products (unchanged shape).
 * ?format=suggest → { products, didYouMean } for the type-ahead dropdown.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const q = (searchParams.get('q') ?? '').trim().slice(0, 100)
  const limit = parseLimit(searchParams.get('limit'), 20, 50)
  const suggest = searchParams.get('format') === 'suggest'

  if (!q) return NextResponse.json(suggest ? { products: [], didYouMean: null } : [])

  const result = await searchCatalog(q, { limit })
  const ids = result.products.map((p) => p.id)
  const rows = ids.length
    ? await prisma.product.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: PUBLIC_PRODUCT_SELECT })
    : []
  const byId = new Map(rows.map((r) => [r.id, r]))
  const products = ids.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p)

  return NextResponse.json(suggest ? { products, didYouMean: result.didYouMean } : products)
}
