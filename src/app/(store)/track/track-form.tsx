'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check, ExternalLink, Package } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { formatPrice, formatDate } from '@/lib/utils'
import type { TrackedOrder } from '@/lib/order-tracking'

const STATUS_TEXT: Record<string, string> = {
  PENDING: 'Received',
  PROCESSING: 'Being prepared',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
}

export function TrackForm({ initialOrder }: { initialOrder: string }) {
  const [orderNumber, setOrderNumber] = useState(initialOrder)
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [order, setOrder] = useState<TrackedOrder | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setOrder(null)
    try {
      const res = await fetch('/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber, email }),
      })
      const body = await res.json().catch(() => null)
      if (res.ok && body?.order) setOrder(body.order)
      else if (res.status === 429) setError('Too many lookups — please wait a few minutes and try again.')
      else setError(body?.error ?? 'Something went wrong. Please try again.')
    } catch {
      setError('Network error — check your connection and try again.')
    }
    setLoading(false)
  }

  const stopped = order && (order.status === 'CANCELLED' || order.status === 'REFUNDED')

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="glass rounded-2xl p-6 space-y-4">
        <Input label="Order number" required value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} placeholder="e.g. VP-M5K2Q8ZT-7H3D" autoComplete="off" />
        <Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
        {error ? <p role="alert" className="text-sm text-red-400">{error}</p> : null}
        <Button type="submit" loading={loading} className="w-full" size="lg">
          Find my order
        </Button>
        <p className="text-xs text-white/40 text-center">
          Have an account? <Link href="/account/orders" className="text-brand-400 hover:text-brand-300">See all your orders</Link>
        </p>
      </form>

      {order ? (
        <section className="glass rounded-2xl p-6 space-y-6" aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold font-mono">#{order.orderNumber}</h2>
              <p className="text-sm text-white/40">Placed {formatDate(order.placedAt)} · {formatPrice(order.total)}</p>
            </div>
            <span className="px-3 py-1 rounded-full text-sm font-medium bg-brand-500/15 text-brand-300">{STATUS_TEXT[order.status] ?? order.status}</span>
          </div>

          {stopped ? (
            <p className="text-sm text-white/60">This order was {order.status === 'CANCELLED' ? 'cancelled' : 'refunded'}. Questions? <Link href="/contact" className="text-brand-400">Contact us</Link>.</p>
          ) : (
            <ol className="grid grid-cols-4 gap-2" aria-label="Order progress">
              {order.steps.map((s) => (
                <li key={s.key} className="flex flex-col items-center text-center gap-2">
                  <span className={`w-8 h-8 rounded-full flex items-center justify-center ${s.done ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/5 text-white/25'}`}>
                    {s.done ? <Check className="w-4 h-4" /> : <span className="w-2 h-2 rounded-full bg-current" />}
                  </span>
                  <span className={`text-xs ${s.done ? 'text-white/80' : 'text-white/35'}`}>{s.label}</span>
                </li>
              ))}
            </ol>
          )}

          {order.awaitingPayment ? (
            <p className="text-sm text-amber-300/90 bg-amber-500/10 border border-amber-400/20 rounded-xl px-4 py-3">
              We&apos;re waiting for your payment. The payment instructions are in your order confirmation email; your order ships once payment is confirmed.
            </p>
          ) : null}

          {(order.trackingNumber || order.shipments.some((s) => s.trackingNumber)) && (
            <div className="space-y-2">
              <h3 className="text-xs uppercase tracking-wider text-white/40">Tracking</h3>
              {order.shipments.filter((s) => s.trackingNumber).map((s, i) => (
                <TrackingLine key={i} carrier={s.carrier} number={s.trackingNumber!} url={s.trackingUrl} />
              ))}
              {order.trackingNumber && !order.shipments.some((s) => s.trackingNumber === order.trackingNumber) ? (
                <TrackingLine carrier={null} number={order.trackingNumber} url={order.trackingUrl} />
              ) : null}
            </div>
          )}

          <div>
            <h3 className="text-xs uppercase tracking-wider text-white/40 mb-2">Items</h3>
            <ul className="divide-y divide-white/5">
              {order.items.map((it, i) => (
                <li key={i} className="flex items-center gap-3 py-2 text-sm">
                  <Package className="w-4 h-4 text-white/30 shrink-0" />
                  <span className="flex-1">{it.name}</span>
                  <span className="text-white/50 tabular-nums">× {it.quantity}</span>
                </li>
              ))}
            </ul>
            {order.shipTo ? <p className="text-xs text-white/40 mt-3">Shipping to {order.shipTo}</p> : null}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function TrackingLine({ carrier, number, url }: { carrier: string | null; number: string; url: string | null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/5 px-4 py-3 text-sm">
      <span>
        {carrier ? <span className="text-white/50">{carrier} · </span> : null}
        <span className="font-mono">{number}</span>
      </span>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300">
          Track package <ExternalLink className="w-3.5 h-3.5" />
        </a>
      ) : null}
    </div>
  )
}
