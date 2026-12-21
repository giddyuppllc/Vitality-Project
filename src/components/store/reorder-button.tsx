'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { RotateCcw } from 'lucide-react'
import { useCart } from '@/hooks/useCart'
import type { ReorderLine } from '@/lib/reorder'

/**
 * Adds a past order's items back to the cart (refs only; the cart shows
 * today's prices) and opens the cart. `skipped` = items no longer sold.
 */
export function ReorderButton({ lines, skipped, compact = false }: { lines: ReorderLine[]; skipped: string[]; compact?: boolean }) {
  const addItem = useCart((s) => s.addItem)
  const router = useRouter()
  const [done, setDone] = useState(false)

  if (lines.length === 0) {
    return compact ? null : <p className="text-xs text-white/40">The items in this order are no longer available to reorder.</p>
  }

  const go = () => {
    for (const l of lines) addItem({ productId: l.productId, variantId: l.variantId, name: l.name, image: l.image, slug: l.slug, quantity: l.quantity })
    setDone(true)
    router.push('/cart')
  }

  return (
    <div className={compact ? '' : 'space-y-2'}>
      <button
        type="button"
        onClick={go}
        disabled={done}
        className={`inline-flex items-center gap-2 rounded-xl font-medium transition-colors disabled:opacity-60 ${
          compact ? 'px-3 py-1.5 text-xs border border-white/10 hover:border-brand-400/50 hover:bg-brand-500/10' : 'px-4 py-2.5 text-sm bg-brand-500 hover:bg-brand-400 text-white'
        }`}
      >
        <RotateCcw className="w-4 h-4" /> {done ? 'Added to cart' : 'Buy again'}
      </button>
      {compact && skipped.length > 0 ? (
        <p className="text-[11px] text-white/40 mt-1" title={`No longer available: ${skipped.join(', ')}`}>
          {skipped.length} item{skipped.length === 1 ? '' : 's'} no longer sold
        </p>
      ) : null}
      {!compact && skipped.length > 0 ? (
        <p className="text-xs text-white/45">Not added (no longer available): {skipped.join(', ')}</p>
      ) : null}
      {!compact ? <p className="text-xs text-white/35">Prices in your cart are today&apos;s prices.</p> : null}
    </div>
  )
}
