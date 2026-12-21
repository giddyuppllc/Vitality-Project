'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { Check, Plus, ShoppingCart } from 'lucide-react'
import { useCart } from '@/hooks/useCart'
import { formatPrice } from '@/lib/utils'
import { sellableVariants } from '@/lib/display-price'
import { productImage, isFallbackImage } from '@/lib/product-image'

export interface BundleItem {
  id: string
  name: string
  slug: string
  price: number
  image: string | null
  variants: { id: string; name: string; price: number }[]
}

/** The size choices for an item: sellable sizes cheapest first, or the product itself. */
function options(p: BundleItem) {
  if (p.variants.length === 0) return p.price > 0 ? [{ id: '', name: '', price: p.price }] : []
  return sellableVariants(p.variants)
}

/**
 * "Frequently bought together" (from real paid orders) — or, when there isn't
 * enough order data yet, a plainly-labelled "Goes well with" from related
 * products. Tick the items, pick sizes, add them all to the cart in one go.
 * The cart holds refs only and re-prices on the server; the total here is the
 * list price of the picked sizes (member and bundle savings apply in the cart).
 */
export function BoughtTogether({
  current,
  others,
  source,
}: {
  current: BundleItem
  others: BundleItem[]
  source: 'orders' | 'related'
}) {
  const addItem = useCart((s) => s.addItem)
  const items = useMemo(() => [current, ...others].filter((p) => options(p).length > 0), [current, others])
  const [picked, setPicked] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((p) => [p.id, true])))
  const [sizes, setSizes] = useState<Record<string, string>>(() => Object.fromEntries(items.map((p) => [p.id, options(p)[0]?.id ?? ''])))
  const [added, setAdded] = useState(false)

  if (items.length < 2) return null

  const chosen = items.filter((p) => picked[p.id])
  const priceOf = (p: BundleItem) => options(p).find((o) => o.id === sizes[p.id])?.price ?? 0
  const total = chosen.reduce((sum, p) => sum + priceOf(p), 0)

  const addAll = () => {
    for (const p of chosen) {
      const opt = options(p).find((o) => o.id === sizes[p.id])
      if (!opt) continue
      addItem({
        productId: p.id,
        variantId: opt.id || undefined,
        name: opt.name ? `${p.name} — ${opt.name}` : p.name,
        slug: p.slug,
        image: p.image ?? undefined,
        quantity: 1,
      })
    }
    setAdded(true)
    setTimeout(() => setAdded(false), 2500)
  }

  const heading = source === 'orders' ? 'Frequently bought together' : 'Goes well with this'
  return (
    <section className="mt-12 glass rounded-2xl p-6" aria-labelledby="bought-together-heading" data-testid="bought-together" data-source={source}>
      <h2 id="bought-together-heading" className="text-xl font-bold mb-1">{heading}</h2>
      <p className="text-xs text-white/40 mb-5">
        {source === 'orders' ? 'Researchers who ordered this often added these.' : 'From the same part of the catalogue.'}
      </p>
      <div className="flex flex-col lg:flex-row lg:items-center gap-6">
        <ul className="flex-1 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {items.map((p, i) => {
            const opts = options(p)
            return (
              <li key={p.id} className={`relative rounded-xl border p-3 flex gap-3 transition-colors ${picked[p.id] ? 'border-brand/50 bg-brand/5' : 'border-white/10 opacity-70'}`}>
                {i > 0 && <Plus className="hidden sm:block absolute -left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" aria-hidden />}
                <input
                  type="checkbox"
                  checked={!!picked[p.id]}
                  onChange={(e) => setPicked((s) => ({ ...s, [p.id]: e.target.checked }))}
                  aria-label={`Include ${p.name}`}
                  className="mt-1 h-4 w-4 accent-brand shrink-0"
                />
                <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-dark-800 shrink-0">
                  <Image
                    src={productImage(p.image ? { images: [{ url: p.image }] } : null)}
                    alt={p.name}
                    fill
                    sizes="56px"
                    className={isFallbackImage(p.image ? { images: [{ url: p.image }] } : null) ? 'object-contain p-1' : 'object-cover'}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  {i === 0 ? (
                    <p className="text-sm font-medium line-clamp-2">This item: {p.name}</p>
                  ) : (
                    <Link href={`/products/${p.slug}`} className="text-sm font-medium line-clamp-2 hover:text-brand-400 transition-colors">
                      {p.name}
                    </Link>
                  )}
                  {opts.length > 1 ? (
                    <select
                      value={sizes[p.id]}
                      onChange={(e) => setSizes((s) => ({ ...s, [p.id]: e.target.value }))}
                      aria-label={`Size for ${p.name}`}
                      className="mt-1.5 w-full px-2 py-1 rounded-md bg-dark-900 border border-white/10 text-xs text-white focus:border-brand focus:outline-none"
                    >
                      {opts.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} · {formatPrice(o.price)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-xs text-white/50 mt-1">
                      {opts[0].name ? `${opts[0].name} · ` : ''}
                      {formatPrice(opts[0].price)}
                    </p>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        <div className="lg:w-56 shrink-0 space-y-3">
          <p className="text-sm text-white/60">
            {chosen.length} item{chosen.length === 1 ? '' : 's'}: <span className="text-white font-bold tabular-nums">{formatPrice(total)}</span>
          </p>
          <button
            type="button"
            onClick={addAll}
            disabled={chosen.length === 0}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-400 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {added ? <Check className="w-4 h-4" /> : <ShoppingCart className="w-4 h-4" />}
            {added ? 'Added to cart' : chosen.length === items.length ? 'Add all to cart' : 'Add selected to cart'}
          </button>
          <p className="text-[11px] text-white/35" role="status" aria-live="polite">
            {added ? 'Your cart shows the final price with any member or bundle savings.' : 'Member and bundle savings apply in the cart.'}
          </p>
        </div>
      </div>
    </section>
  )
}
