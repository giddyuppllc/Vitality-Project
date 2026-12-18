import { prisma } from '@/lib/prisma'

/**
 * Live pricing problems for /admin/pricing-health (admin only — reads cost).
 * Computed on request from the database; nothing runs at startup.
 */
export type HealthKind =
  | 'product-price-drift'
  | 'no-size'
  | 'zero-price'
  | 'member-not-below'
  | 'below-cost'
  | 'missing-cost'
  | 'no-coa'

export interface HealthIssue {
  kind: HealthKind
  productId: string
  productName: string
  slug: string
  size: string | null
  detail: string
  /** Where to fix it. */
  href: string
}

export const HEALTH_LABEL: Record<HealthKind, { title: string; help: string; severe: boolean }> = {
  'product-price-drift': { title: 'Product price disagrees with its sizes', help: 'Product.price must equal the cheapest size. Saving any size re-derives it.', severe: true },
  'no-size': { title: 'Active product with no size', help: 'It can only be sold through the fallback price. Add a size.', severe: true },
  'zero-price': { title: 'Size priced at $0', help: 'Checkout refuses it, so shoppers can’t buy this size.', severe: true },
  'member-not-below': { title: 'Member price not below the store price', help: 'Members would pay the same or more.', severe: true },
  'below-cost': { title: 'Price below cost', help: 'Selling at a loss.', severe: true },
  'missing-cost': { title: 'No cost entered', help: 'Margins and markups can’t be worked out.', severe: false },
  'no-coa': { title: 'No certificate of analysis', help: 'No CoA is linked to this product and size.', severe: false },
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const usd = (c: number) => `$${(c / 100).toFixed(2)}`

const UNIT_MG: Record<string, number> = { mg: 1, g: 1000, mcg: 0.001, ug: 0.001, 'µg': 0.001, iu: NaN, ml: NaN }

/**
 * The strengths written in a size name or a CoA's strength field, as
 * comparable amounts: "10 mg" → [10 mg]; "5 / 5 mg" → [5 mg, 5 mg];
 * "2/5/10/20mg" → [2, 5, 10, 20 mg] (a unit after a list applies to every
 * number before it); "1.5 g" → [1500 mg]. Units without a mg equivalent (IU,
 * mL) are kept as text. A number with no unit anywhere has unit ''.
 */
export function parseStrengths(text: string | null | undefined): string[] {
  const out: string[] = []
  let pending: number[] = []
  const flush = (unit: string) => {
    for (const n of pending) {
      const f = UNIT_MG[unit]
      out.push(unit === '' ? `${n}` : Number.isNaN(f) ? `${n}${unit}` : `${Math.round(n * f * 1000) / 1000}mg`)
    }
    pending = []
  }
  for (const m of (text ?? '').toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*(mcg|µg|ug|mg|g|iu|ml)?(?![a-z])/g)) {
    pending.push(Number(m[1]))
    if (m[2]) flush(m[2])
  }
  flush('')
  return out
}

/**
 * Does a CoA (its strength text; null = covers every size) cover this size?
 * Compared by parsed amounts, not text: "2/5/10/20mg" covers "10 mg",
 * "5 / 5 mg" covers "5mg + 5mg". A size with no strength in its name
 * ("Standard") is covered by any CoA for the product.
 */
export function coaCoversSize(coaVariant: string | null | undefined, sizeName: string): boolean {
  if (coaVariant == null || coaVariant.trim() === '') return true
  if (norm(coaVariant) === norm(sizeName)) return true
  const size = parseStrengths(sizeName)
  if (!size.length) return true
  const cert = parseStrengths(coaVariant)
  if (!cert.length) return false
  const bare = (x: string) => x.replace(/[a-zµ]+$/, '')
  // A unit-less number on either side matches on the number alone.
  return size.every((a) => cert.some((b) => a === b || ((!/[a-zµ]$/.test(a) || !/[a-zµ]$/.test(b)) && bare(a) === bare(b))))
}

export async function loadPricingHealth(): Promise<HealthIssue[]> {
  const [products, coas] = await Promise.all([
    prisma.product.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        slug: true,
        price: true,
        category: { select: { slug: true } },
        variants: { orderBy: { price: 'asc' }, select: { id: true, name: true, price: true, memberPrice: true } },
        economics: { select: { variantKey: true, supplierCost: true, wholesalePrice: true } },
      },
    }),
    prisma.certificateOfAnalysis.findMany({ where: { productSlug: { not: null } }, select: { productSlug: true, variant: true } }),
  ])
  const coaBySlug = new Map<string, Array<string | null>>()
  for (const c of coas) coaBySlug.set(c.productSlug!, [...(coaBySlug.get(c.productSlug!) ?? []), c.variant])

  const out: HealthIssue[] = []
  for (const p of products) {
    const edit = `/admin/products/${p.id}/edit`
    const sheet = `/admin/pricing?q=${encodeURIComponent(p.name)}`
    const add = (kind: HealthKind, size: string | null, detail: string, href = edit) =>
      out.push({ kind, productId: p.id, productName: p.name, slug: p.slug, size, detail, href })

    if (p.variants.length === 0) {
      add('no-size', null, `Sold at the product price ${usd(p.price)} with no size behind it.`)
      continue
    }
    const sellable = p.variants.filter((v) => v.price > 0)
    if (sellable.length && p.price !== sellable[0].price) {
      add('product-price-drift', null, `Product says ${usd(p.price)}; the cheapest size is ${usd(sellable[0].price)} (that is what checkout charges).`)
    }
    const econ = new Map(p.economics.map((e) => [e.variantKey, e]))
    const isSupply = p.category?.slug === 'supplies'
    const certs = coaBySlug.get(p.slug) ?? []
    for (const v of p.variants) {
      if (v.price <= 0) add('zero-price', v.name, 'No price set.')
      if (v.memberPrice != null && v.memberPrice > 0 && v.price > 0 && v.memberPrice >= v.price) {
        add('member-not-below', v.name, `Member ${usd(v.memberPrice)} vs store ${usd(v.price)}.`, sheet)
      }
      const e = econ.get(v.id)
      const cost = e?.supplierCost ?? null
      if (cost == null || cost <= 0) add('missing-cost', v.name, 'Enter the cost per vial or kit.', sheet)
      else {
        const loss = [
          v.price > 0 && v.price < cost ? `store ${usd(v.price)}` : null,
          v.memberPrice != null && v.memberPrice > 0 && v.memberPrice < cost ? `member ${usd(v.memberPrice)}` : null,
          e?.wholesalePrice != null && e.wholesalePrice > 0 && e.wholesalePrice < cost ? `wholesale ${usd(e.wholesalePrice)}` : null,
        ].filter(Boolean)
        if (loss.length) add('below-cost', v.name, `${loss.join(', ')} below cost ${usd(cost)}.`, sheet)
      }
      if (!isSupply && !certs.some((c) => coaCoversSize(c, v.name))) {
        add('no-coa', v.name, 'Upload or link a CoA for this size.', `/admin/coa?q=${encodeURIComponent(p.name)}`)
      }
    }
  }
  return out
}
