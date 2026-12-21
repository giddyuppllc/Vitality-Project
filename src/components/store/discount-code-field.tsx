'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, Tag, X } from 'lucide-react'
import { useAppliedDiscount } from '@/hooks/useAppliedDiscount'
import { formatPrice } from '@/lib/utils'
import type { DiscountPreview } from '@/lib/checkout-discount'

export type CartRefForDiscount = { productId: string; variantId?: string | null; quantity: number }

/**
 * Discount code box with an Apply button (cart + checkout).
 *
 * Apply asks /api/cart/discount what the code does to THIS cart — priced the
 * way the order will be charged — and shows the result: the amount off and
 * the new total, a referral-code note, or why it doesn't apply. The applied
 * code is remembered for checkout (useAppliedDiscount) and re-checked
 * whenever the cart changes. The order route validates it once more.
 */
export function DiscountCodeField({
  items,
  onPreview,
  onDraftChange,
  compact = false,
}: {
  items: CartRefForDiscount[]
  /** Latest result for the remembered code (any status), or null when none is applied. */
  onPreview?: (preview: DiscountPreview | null) => void
  /** What is typed in the box, so a page can notice a code that was never applied. */
  onDraftChange?: (draft: string) => void
  compact?: boolean
}) {
  const applied = useAppliedDiscount((s) => s.code)
  const setApplied = useAppliedDiscount((s) => s.setCode)
  const [input, setInput] = useState(applied ?? '')
  const [preview, setPreview] = useState<DiscountPreview | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const onPreviewRef = useRef(onPreview)
  onPreviewRef.current = onPreview
  const onDraftRef = useRef(onDraftChange)
  onDraftRef.current = onDraftChange
  useEffect(() => {
    onDraftRef.current?.(input)
  }, [input])

  // sessionStorage rehydrates after the first render.
  useEffect(() => {
    if (applied && !input) setInput(applied)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied])

  const cartKey = items.map((i) => `${i.productId}|${i.variantId ?? ''}|${i.quantity}`).join(',')
  // The code + cart last checked, so applying doesn't immediately check twice.
  const lastChecked = useRef('')

  async function check(code: string): Promise<DiscountPreview | null> {
    setChecking(true)
    setError(null)
    try {
      const res = await fetch('/api/cart/discount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          items: items.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity })),
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(res.status === 429 ? 'Too many tries — wait a minute and try again.' : body.error || 'Could not check that code')
        return null
      }
      return body as DiscountPreview
    } catch {
      setError('Could not check that code')
      return null
    } finally {
      setChecking(false)
    }
  }

  // Re-check the remembered code whenever the cart changes (a minimum spend,
  // product rule or BOGO can stop or start applying).
  useEffect(() => {
    if (!applied || items.length === 0) {
      setPreview(null)
      onPreviewRef.current?.(null)
      return
    }
    const key = `${applied}#${cartKey}`
    if (lastChecked.current === key) return
    lastChecked.current = key
    let cancelled = false
    let done = false
    void check(applied).then((p) => {
      done = true
      if (cancelled) return
      setPreview(p)
      onPreviewRef.current?.(p)
    })
    return () => {
      cancelled = true
      if (!done) lastChecked.current = ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, cartKey])

  async function apply(e?: React.FormEvent | React.MouseEvent) {
    e?.preventDefault()
    const code = input.trim().toUpperCase()
    if (!code) return
    const p = await check(code)
    if (!p) return
    lastChecked.current = `${code}#${cartKey}`
    setPreview(p)
    if (p.status === 'invalid') {
      setApplied(null)
      onPreview?.(null)
    } else {
      setApplied(code)
      onPreview?.(p)
    }
  }

  function remove() {
    lastChecked.current = ''
    setApplied(null)
    setInput('')
    setPreview(null)
    setError(null)
    onPreview?.(null)
  }

  const isApplied = !!applied && preview?.status !== 'invalid'

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'} data-testid="discount-code-field">
      <label htmlFor={compact ? 'discount-code-cart' : 'discount-code-checkout'} className="text-xs uppercase tracking-wider text-white/50 block">
        Discount code
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Tag className="w-4 h-4 text-white/30 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
          <input
            id={compact ? 'discount-code-cart' : 'discount-code-checkout'}
            type="text"
            value={input}
            autoComplete="off"
            onChange={(e) => {
              setInput(e.target.value.toUpperCase())
              if (preview?.status === 'invalid') setPreview(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void apply(e as unknown as React.FormEvent)
            }}
            placeholder="Enter code"
            disabled={isApplied}
            aria-describedby="discount-code-status"
            className="w-full pl-9 pr-3 py-2.5 bg-dark-900 border border-white/10 rounded-lg text-white placeholder:text-white/30 text-sm uppercase focus:border-brand focus:outline-none disabled:opacity-70"
          />
        </div>
        {isApplied ? (
          <button
            type="button"
            onClick={remove}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-white/10 text-sm text-white/70 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-4 h-4" /> Remove
          </button>
        ) : (
          <button
            type="button"
            onClick={apply}
            disabled={checking || !input.trim() || items.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-brand-500 hover:bg-brand-400 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Apply
          </button>
        )}
      </div>
      <div id="discount-code-status" role="status" aria-live="polite" className="text-xs min-h-[1rem]">
        {error ? (
          <p className="text-red-300">{error}</p>
        ) : preview?.status === 'applied' ? (
          <p className="text-emerald-300 flex items-start gap-1.5">
            <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              <strong>{preview.code}</strong>{' '}
              {preview.freeShipping
                ? 'applied — free shipping on this order.'
                : `applied — ${formatPrice(preview.amountCents)} off. New total ${formatPrice(preview.totalAfterCents)}`}
              {!preview.freeShipping && <span className="text-white/40"> (before shipping and tax)</span>}
            </span>
          </p>
        ) : preview?.status === 'referral' ? (
          <p className="text-sky-300 flex items-start gap-1.5">
            <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              <strong>{preview.code}</strong> is a referral code — your order will be credited to the person who referred you. It doesn&apos;t take money off.
            </span>
          </p>
        ) : preview?.status === 'invalid' ? (
          <p className="text-red-300">
            <strong>{preview.code}</strong>: {preview.reason}
          </p>
        ) : null}
      </div>
    </div>
  )
}
