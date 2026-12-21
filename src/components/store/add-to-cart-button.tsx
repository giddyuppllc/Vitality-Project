'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ShoppingCart, Check, Plus, Minus } from 'lucide-react'
import { useCart } from '@/hooks/useCart'
import { sellableVariants } from '@/lib/display-price'
import { shopperUnitPrice } from '@/lib/member-price'
import { useMemberPricing } from '@/components/store/member-pricing'
import { formatPrice } from '@/lib/utils'
import { useSelectedSize } from '@/components/store/selected-size'
import { RestockSignup } from '@/components/store/restock-signup'

interface Variant {
  id: string
  name: string
  price: number
  inventory: number
  memberPrice?: number | null
  /** This size's own SKU (shown when picked). */
  sku?: string | null
  /** Admin-set shipping note for this size, e.g. a lead time. */
  shipNote?: string | null
  /** This size's own photo, when it has one (the cart line shows it). */
  image?: string | null
}

interface Props {
  product: {
    id: string
    name: string
    price: number
    memberPrice?: number | null
    slug: string
    image?: string
    inventory: number
    variants: Variant[]
  }
}

export function AddToCartButton({ product }: Props) {
  const addItem = useCart((s) => s.addItem)
  const pricing = useMemberPricing()
  // A $0 variant is refused by the pricing engine ('price-unset'), so it is
  // never offered here — it used to render as "Add to cart — $0.00" and then
  // vanish from the cart as unavailable. Cheapest size first, matching the
  // "from" price on the card and the page headline.
  const variants = sellableVariants(product.variants)
  const hasVariants = variants.length > 0
  const unsellable =
    (product.variants?.length ?? 0) > 0 ? !hasVariants : !(product.price > 0)
  // On a product page the photo follows the picked size (shared state).
  const shared = useSelectedSize()
  const [localVariantId, setLocalVariantId] = useState<string | null>(
    hasVariants ? variants[0].id : null,
  )
  const variantId = shared ? (shared.variantId ?? (hasVariants ? variants[0].id : null)) : localVariantId
  const setVariantId = shared ? shared.setVariantId : setLocalVariantId
  const [qty, setQty] = useState(1)
  const [added, setAdded] = useState(false)

  const selectedVariant = hasVariants
    ? variants.find((v) => v.id === variantId) ?? variants[0]
    : null

  // The button shows what checkout will charge this shopper (lib/pricing).
  // (member price, then any live promotion — the same per-unit rule).
  const unitPrice = shopperUnitPrice(
    selectedVariant?.price ?? product.price,
    selectedVariant ? selectedVariant.memberPrice : product.memberPrice,
    pricing,
    { productId: product.id, variantId: selectedVariant?.id ?? null },
  )
  // A product sold in one plain "Standard" size needs no size picker.
  const showSizes = hasVariants && !(variants.length === 1 && variants[0].name === 'Standard')

  const handleAdd = () => {
    if (unsellable) return
    // Cart only stores REFS — productId, variantId, quantity + display
    // fields. Price is intentionally NOT passed; the cart and checkout
    // pages always derive prices from /api/cart on the server, with the
    // same member rule (lib/pricing) as the `unitPrice` on this button.
    addItem({
      productId: product.id,
      variantId: selectedVariant?.id,
      name: product.name + (selectedVariant ? ` — ${selectedVariant.name}` : ''),
      image: selectedVariant?.image ?? product.image,
      slug: product.slug,
      quantity: qty,
    })
    setAdded(true)
    setTimeout(() => setAdded(false), 1800)
  }

  return (
    <div className="space-y-4">
      {showSizes && (
        <div className="space-y-2">
          <p id="variant-label" className="text-xs uppercase tracking-[0.12em] text-white/60 font-semibold">
            Strength / size
          </p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="variant-label">
            {variants.map((v) => {
              // ProductVariant.inventory is a display-only signal here — checkout
              // doesn't gate on it (drop-ship model). inventory>0 = "In Stock"
              // badge (green), inventory===0 = "Pre-order" badge (amber). Customers
              // can buy either way; the badge sets expectations.
              const inStock = v.inventory > 0
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setVariantId(v.id)}
                  aria-pressed={v.id === variantId}
                  className={`rounded-lg border px-3 py-2.5 text-left text-sm transition-all duration-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                    v.id === variantId
                      ? 'border-brand-400 bg-brand-500/15 text-white shadow-[0_0_18px_-6px_rgba(99,102,241,0.9)]'
                      : 'border-white/10 bg-white/[0.02] text-white/70 hover:border-white/25 hover:text-white hover:-translate-y-px'
                  }`}
                  data-testid={`variant-${v.id}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{v.name}</span>
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                        inStock
                          ? 'bg-emerald-400/15 text-emerald-300 border border-emerald-400/30'
                          : 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                      }`}
                    >
                      {inStock ? 'In stock' : 'Pre-order'}
                    </span>
                  </div>
                  {(() => {
                    const m = shopperUnitPrice(v.price, v.memberPrice, pricing, { productId: product.id, variantId: v.id })
                    return m < v.price ? (
                      <div className="text-xs mt-0.5">
                        <span className="text-white/45 line-through decoration-red-500 decoration-2">{formatPrice(v.price)}</span>{' '}
                        <span className="font-semibold text-emerald-300">{formatPrice(m)}</span>
                      </div>
                    ) : (
                      <div className="text-xs text-white/50 mt-0.5">{formatPrice(v.price)}</div>
                    )
                  })()}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {selectedVariant?.shipNote && (
        <p className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-200/90" data-testid="size-ship-note">
          {selectedVariant.name !== 'Standard' && <strong className="text-amber-200">{selectedVariant.name}: </strong>}
          {selectedVariant.shipNote}
        </p>
      )}
      {/* Sold out: pre-order still works (checkout doesn't gate on stock),
          or ask for one email when it's back (lib/restock-signup.ts). */}
      {!unsellable && (selectedVariant ? selectedVariant.inventory <= 0 : product.inventory <= 0) && (
        <RestockSignup
          productId={product.id}
          variantId={selectedVariant?.id ?? null}
          label={selectedVariant && showSizes ? `${product.name} ${selectedVariant.name}` : product.name}
        />
      )}
      {selectedVariant?.sku && (
        <p className="text-white/40 text-xs" data-testid="size-sku">SKU: {selectedVariant.sku}</p>
      )}

      <div className="flex items-center gap-3">
        <div className="flex items-center rounded-lg border border-white/10 bg-white/[0.02]">
          <button
            type="button"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            className="w-11 h-11 flex items-center justify-center rounded-l-lg text-white/70 hover:text-white hover:bg-white/5 disabled:opacity-40"
            disabled={qty <= 1}
            aria-label="Decrease quantity"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span key={qty} className="store-swap px-1 min-w-[28px] justify-center text-sm tabular-nums" aria-live="polite">{qty}</span>
          <button
            type="button"
            onClick={() => setQty((q) => q + 1)}
            className="w-11 h-11 flex items-center justify-center rounded-r-lg text-white/70 hover:text-white hover:bg-white/5"
            aria-label="Increase quantity"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <Button
          onClick={handleAdd}
          size="lg"
          className={`flex-1 min-h-12 ${added ? '!bg-emerald-500 !shadow-emerald-500/30' : ''}`}
          disabled={unsellable}
          aria-live="polite"
        >
          {unsellable ? (
            <>Currently unavailable</>
          ) : added ? (
            <span key="added" className="store-swap">
              <Check className="w-5 h-5" />
              Added — ${((unitPrice * qty) / 100).toFixed(2)}
            </span>
          ) : (
            <>
              <ShoppingCart className="w-5 h-5" />
              Add to cart — ${((unitPrice * qty) / 100).toFixed(2)}
            </>
          )}
        </Button>
      </div>

      <p className="text-[11px] text-white/60 leading-relaxed">
        Pay via Zelle. After you place the order we email you the send-to address. Items ship same day funds arrive.
      </p>
    </div>
  )
}
