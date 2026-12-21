'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { CheckCircle2, Minus, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { WHOLESALE_INVOICE_NOTE, formatCents, type WholesalePaymentMethod } from '@/lib/wholesale-shared'
import type { BankDetails } from '@/lib/site-settings'
import { BankTransferDetails } from '@/components/store/bank-transfer-details'

export interface PortalLine {
  productId: string
  variantId: string | null
  name: string
  size: string | null
  image: string
  unitPrice: number
}

interface Address {
  name?: string | null
  line1?: string | null
  line2?: string | null
  city?: string | null
  state?: string | null
  zip?: string | null
}

interface Placed {
  orderNumber: string
  subtotal: number
  paymentMethod: WholesalePaymentMethod
  zelle: { primary: string; displayName: string | null; altHandle: string | null } | null
  bank?: BankDetails | null
}

const keyOf = (l: { productId: string; variantId: string | null }) => `${l.productId}:${l.variantId ?? ''}`

export function WholesaleOrderForm({
  catalogue,
  minimumCents,
  defaultAddress,
}: {
  catalogue: PortalLine[]
  minimumCents: number
  defaultAddress: Address
}) {
  const [qty, setQty] = useState<Record<string, number>>({})
  const [query, setQuery] = useState('')
  const [payment, setPayment] = useState<WholesalePaymentMethod>('zelle')
  const [notes, setNotes] = useState('')
  const [addr, setAddr] = useState({
    name: defaultAddress.name ?? '',
    line1: defaultAddress.line1 ?? '',
    line2: defaultAddress.line2 ?? '',
    city: defaultAddress.city ?? '',
    state: defaultAddress.state ?? '',
    zip: defaultAddress.zip ?? '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [placed, setPlaced] = useState<Placed | null>(null)

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return catalogue
    return catalogue.filter((l) => `${l.name} ${l.size ?? ''}`.toLowerCase().includes(q))
  }, [catalogue, query])

  const selected = catalogue.filter((l) => (qty[keyOf(l)] ?? 0) > 0)
  const total = selected.reduce((s, l) => s + l.unitPrice * (qty[keyOf(l)] ?? 0), 0)
  const units = selected.reduce((s, l) => s + (qty[keyOf(l)] ?? 0), 0)
  const pct = minimumCents > 0 ? Math.min(100, Math.round((total / minimumCents) * 100)) : 100
  const meetsMin = total >= minimumCents && total > 0

  const setLine = (k: string, n: number) =>
    setQty((prev) => ({ ...prev, [k]: Math.max(0, Math.min(100_000, Number.isFinite(n) ? Math.floor(n) : 0)) }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!meetsMin) return
    setSubmitting(true)
    setError('')
    try {
      const res = await fetch('/api/wholesale/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: selected.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: qty[keyOf(l)] })),
          paymentMethod: payment,
          notes,
          shippingAddress: addr,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Your order could not be placed. Please try again.')
      setPlaced(data)
      setQty({})
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Your order could not be placed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (placed) {
    return (
      <div className="glass rounded-2xl p-8 max-w-2xl mx-auto">
        <div className="text-center mb-6">
          <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
          <h2 className="text-2xl font-bold">Order #{placed.orderNumber} received</h2>
          <p className="text-white/60 mt-2">Products total {formatCents(placed.subtotal)}. {WHOLESALE_INVOICE_NOTE}</p>
        </div>
        {placed.paymentMethod === 'paylink' ? (
          <div className="rounded-xl border border-brand-500/40 bg-brand-500/10 p-5 text-center">
            <p className="font-semibold mb-1">You&apos;ll receive a pay link by email</p>
            <p className="text-sm text-white/60">It will include shipping and any tax. We ship once it&apos;s paid.</p>
          </div>
        ) : placed.zelle ? (
          <div className="rounded-xl border border-brand-500/40 bg-brand-500/10 p-5 space-y-3">
            <p className="font-semibold">Pay by Zelle</p>
            {placed.zelle.displayName && (
              <div>
                <p className="text-xs uppercase tracking-wider text-white/50">Recipient name</p>
                <p className="font-medium">{placed.zelle.displayName}</p>
              </div>
            )}
            <div>
              <p className="text-xs uppercase tracking-wider text-white/50">Send Zelle to</p>
              <p className="font-mono text-lg break-all">{placed.zelle.primary}</p>
              {placed.zelle.altHandle && <p className="text-sm text-white/60">or {placed.zelle.altHandle}</p>}
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-white/50">Memo / note (required)</p>
              <p className="font-mono text-lg">#{placed.orderNumber}</p>
            </div>
            <p className="text-sm text-white/60">
              Shipping and any tax are added to your invoice — we&apos;ll email you the final amount to send. These
              details are also in your confirmation email.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-brand-500/40 bg-brand-500/10 p-5 text-center text-sm text-white/70">
            We&apos;ll email you the Zelle details and your invoice total shortly.
          </div>
        )}
        {placed.bank && (
          <div className="mt-4">
            <BankTransferDetails bank={placed.bank} orderNumber={placed.orderNumber} />
          </div>
        )}
        <div className="flex flex-wrap gap-3 justify-center mt-6">
          <Link href="/wholesale/portal/orders" className="text-brand-400 hover:text-brand-300 text-sm font-medium">
            View your wholesale orders
          </Link>
          <button type="button" onClick={() => setPlaced(null)} className="text-white/60 hover:text-white text-sm">
            Place another order
          </button>
        </div>
      </div>
    )
  }

  if (catalogue.length === 0) {
    return (
      <div className="glass rounded-2xl p-8 text-center text-white/60">
        The wholesale catalogue is being updated. Please check back soon, or reply to your approval email.
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="grid lg:grid-cols-[1fr_360px] gap-8 items-start">
      <div>
        <div className="relative mb-4">
          <Search className="w-4 h-4 text-white/40 absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the wholesale catalogue"
            aria-label="Search the wholesale catalogue"
            className="w-full pl-11 pr-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        <ul className="glass rounded-2xl divide-y divide-white/5">
          {visible.map((l) => {
            const k = keyOf(l)
            const n = qty[k] ?? 0
            return (
              <li key={k} className={cn('flex items-center gap-4 p-4', n > 0 && 'bg-brand-500/5')}>
                <Image src={l.image} alt="" width={56} height={56} className="w-14 h-14 rounded-lg object-cover bg-white/5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{l.name}</p>
                  <p className="text-sm text-white/50">
                    {l.size ? `${l.size} · ` : ''}
                    <span className="text-white/80">{formatCents(l.unitPrice)}</span> / unit
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Fewer ${l.name}${l.size ? ` ${l.size}` : ''}`}
                    onClick={() => setLine(k, n - 1)}
                    disabled={n === 0}
                    className="w-8 h-8 rounded-lg border border-white/10 flex items-center justify-center text-white/70 hover:bg-white/5 disabled:opacity-30"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100000}
                    value={n || ''}
                    placeholder="0"
                    onChange={(e) => setLine(k, Number.parseInt(e.target.value || '0', 10))}
                    aria-label={`Quantity of ${l.name}${l.size ? ` ${l.size}` : ''}`}
                    className="w-16 h-8 rounded-lg bg-dark-700 border border-white/10 text-center text-sm [appearance:textfield]"
                  />
                  <button
                    type="button"
                    aria-label={`More ${l.name}${l.size ? ` ${l.size}` : ''}`}
                    onClick={() => setLine(k, n + 1)}
                    className="w-8 h-8 rounded-lg border border-white/10 flex items-center justify-center text-white/70 hover:bg-white/5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="w-24 text-right text-sm font-mono hidden sm:block">{n > 0 ? formatCents(l.unitPrice * n) : ''}</p>
              </li>
            )
          })}
          {visible.length === 0 && <li className="p-6 text-center text-sm text-white/50">No products match “{query}”.</li>}
        </ul>
      </div>

      <aside className="glass rounded-2xl p-6 space-y-5 lg:sticky lg:top-48">
        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-white/60">Products total</span>
            <span className="text-2xl font-bold font-mono">{formatCents(total)}</span>
          </div>
          <p className="text-xs text-white/40 mt-1">
            {units} unit{units === 1 ? '' : 's'} · {WHOLESALE_INVOICE_NOTE}
          </p>
        </div>

        <div>
          <div className="flex justify-between text-xs text-white/60 mb-1.5">
            <span>{formatCents(minimumCents)} minimum</span>
            <span>{meetsMin ? 'Minimum reached' : `${formatCents(Math.max(0, minimumCents - total))} to go`}</span>
          </div>
          <div
            className="h-2.5 rounded-full bg-white/10 overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label="Progress to the wholesale minimum"
          >
            <div
              className={cn('h-full rounded-full transition-all', meetsMin ? 'bg-emerald-400' : 'bg-brand-500')}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-white/70 mb-2">Payment</legend>
          {(
            [
              ['zelle', 'Zelle', 'We show the Zelle details after you order.'],
              ['paylink', 'Send me a pay link', 'We email you a pay link for this order.'],
            ] as const
          ).map(([value, label, hint]) => (
            <label
              key={value}
              className={cn(
                'flex items-start gap-3 rounded-xl border p-3 cursor-pointer',
                payment === value ? 'border-brand-500/60 bg-brand-500/10' : 'border-white/10 hover:bg-white/5',
              )}
            >
              <input
                type="radio"
                name="payment"
                value={value}
                checked={payment === value}
                onChange={() => setPayment(value)}
                className="mt-1 accent-brand-500"
              />
              <span>
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-xs text-white/50">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-white/70 mb-2">Ship to</legend>
          <Input label="Name or company" value={addr.name} onChange={(e) => setAddr({ ...addr, name: e.target.value })} required />
          <Input label="Street address" value={addr.line1} onChange={(e) => setAddr({ ...addr, line1: e.target.value })} required autoComplete="address-line1" />
          <Input label="Suite / unit (optional)" value={addr.line2} onChange={(e) => setAddr({ ...addr, line2: e.target.value })} autoComplete="address-line2" />
          <div className="grid grid-cols-[1fr_80px_100px] gap-2">
            <Input label="City" value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} required autoComplete="address-level2" />
            <Input label="State" value={addr.state} onChange={(e) => setAddr({ ...addr, state: e.target.value })} required maxLength={40} autoComplete="address-level1" />
            <Input label="ZIP" value={addr.zip} onChange={(e) => setAddr({ ...addr, zip: e.target.value })} required autoComplete="postal-code" />
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="ws-notes" className="text-sm font-medium text-white/70">Order notes (optional)</label>
          <textarea
            id="ws-notes"
            rows={3}
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="PO number, delivery instructions…"
            className="w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none text-sm"
          />
        </div>

        {error && (
          <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <Button type="submit" size="lg" className="w-full" loading={submitting} disabled={!meetsMin}>
          {meetsMin ? `Place order · ${formatCents(total)}` : `Add ${formatCents(Math.max(0, minimumCents - total))} to order`}
        </Button>
        <p className="text-[11px] text-white/40 leading-relaxed">
          Research use only. Not for human or animal consumption. By ordering you confirm these products are purchased
          for laboratory research.
        </p>
      </aside>
    </form>
  )
}
