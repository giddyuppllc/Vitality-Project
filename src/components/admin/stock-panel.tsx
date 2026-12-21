'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { Boxes, Loader2, BellRing } from 'lucide-react'
import { adminRequest, requestReauth } from '@/components/admin/save-guard'

type Reason = 'SALE' | 'RESTOCK' | 'ADJUSTMENT' | 'RETURN' | 'CANCEL_RESTORE' | 'CORRECTION'

const REASONS: Record<Reason, string> = {
  SALE: 'Sale',
  RESTOCK: 'Restock',
  ADJUSTMENT: 'Adjustment',
  RETURN: 'Return',
  CANCEL_RESTORE: 'Cancelled order restored',
  CORRECTION: 'Count correction',
}
const MANUAL: Reason[] = ['RESTOCK', 'ADJUSTMENT', 'RETURN', 'CANCEL_RESTORE', 'CORRECTION']

interface Movement {
  id: string
  variantId: string | null
  variantName: string | null
  delta: number
  resultingLevel: number
  reason: Reason
  note: string | null
  actorEmail: string | null
  orderId: string | null
  orderNumber: string | null
  createdAt: string
}

interface StockData {
  product: { id: string; name: string; inventory: number; variants: { id: string; name: string; inventory: number }[] }
  movements: Movement[]
  total: number
  waiting: Record<string, number>
}

const field = 'w-full px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500'

/**
 * Product edit page: stock per size, who is waiting for a restock, the
 * "Adjust stock" action (+/- units with a reason and a note) and this
 * product's stock history (lib/stock-ledger.ts).
 */
export function StockPanel({ productId, refreshKey, onAdjusted }: { productId: string; refreshKey: number; onAdjusted?: () => void }) {
  const [data, setData] = useState<StockData | null>(null)
  const [loadError, setLoadError] = useState('')
  const [tick, setTick] = useState(0)
  const [target, setTarget] = useState('')
  const [direction, setDirection] = useState<'add' | 'take'>('add')
  const [units, setUnits] = useState('')
  const [reason, setReason] = useState<Reason>('RESTOCK')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const ids = useId()

  useEffect(() => {
    let live = true
    adminRequest<StockData>(`/api/admin/products/${productId}/stock`).then((r) => {
      if (!live) return
      if (!r.ok) return setLoadError(r.data.error ?? 'Could not load stock history')
      setLoadError('')
      setData(r.data)
      setTarget((t) => t || r.data.product.variants[0]?.id || '')
    })
    return () => {
      live = false
    }
  }, [productId, refreshKey, tick])

  const sized = (data?.product.variants.length ?? 0) > 0
  const levels = data ? (sized ? data.product.variants : [{ id: '', name: 'Stock', inventory: data.product.inventory }]) : []
  const waitingTotal = data ? Object.values(data.waiting).reduce((a, b) => a + b, 0) : 0

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setMsg(null)
    const n = Number(units)
    if (!Number.isInteger(n) || n <= 0) return setMsg({ kind: 'err', text: 'Enter a whole number of units, 1 or more.' })
    if (!note.trim()) return setMsg({ kind: 'err', text: 'Add a note saying why (e.g. "Delivery received, invoice 1042").' })
    setBusy(true)
    const r = await adminRequest<{ level: number }>(`/api/admin/products/${productId}/stock`, {
      method: 'POST',
      body: JSON.stringify({ variantId: sized ? target : null, delta: direction === 'add' ? n : -n, reason, note: note.trim() }),
    })
    setBusy(false)
    if (r.authLost) {
      requestReauth(() => submit(e))
      return setMsg({ kind: 'err', text: r.data.error ?? 'Sign in again, then retry.' })
    }
    if (!r.ok) return setMsg({ kind: 'err', text: r.data.error ?? 'Adjustment failed' })
    setMsg({ kind: 'ok', text: `Saved — stock is now ${r.data.level}.` })
    setUnits('')
    setNote('')
    setTick((t) => t + 1)
    onAdjusted?.()
  }

  return (
    <div className="glass rounded-2xl p-6 space-y-5" data-testid="stock-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold text-white/80 flex items-center gap-2">
          <Boxes className="w-4 h-4 text-brand-400" /> Stock &amp; history
        </h2>
        <Link href={`/admin/stock?productId=${productId}`} className="text-xs text-brand-400 hover:text-brand-300">
          All movements for this product →
        </Link>
      </div>

      {loadError && <p role="alert" className="text-sm text-red-300">{loadError}</p>}
      {!data && !loadError && <Loader2 className="w-5 h-5 animate-spin text-brand-400" aria-label="Loading stock" />}

      {data && (
        <>
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {levels.map((l) => {
              const waiting = data.waiting[l.id || productId] ?? 0
              return (
                <li key={l.id || 'product'} className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5">
                  <p className="text-xs text-white/50 truncate">{l.name}</p>
                  <p className={`text-lg font-bold tabular-nums ${l.inventory <= 0 ? 'text-amber-300' : 'text-white'}`}>{l.inventory}</p>
                  {waiting > 0 && (
                    <p className="text-[11px] text-emerald-300/90 flex items-center gap-1">
                      <BellRing className="w-3 h-3" aria-hidden /> {waiting} waiting for restock
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
          {waitingTotal > 0 && (
            <p className="text-xs text-white/45">
              {waitingTotal} shopper{waitingTotal === 1 ? ' has' : 's have'} asked to be emailed when sold-out sizes are back. They are emailed once by the daily
              stock job after the size has stock again.
            </p>
          )}

          <form onSubmit={submit} className="rounded-xl border border-white/10 bg-white/[0.02] p-4 space-y-3" aria-labelledby={`${ids}-h`}>
            <h3 id={`${ids}-h`} className="text-sm font-semibold text-white/80">Adjust stock</h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {sized && (
                <div>
                  <label htmlFor={`${ids}-size`} className="block text-xs text-white/50 mb-1">Size</label>
                  <select id={`${ids}-size`} value={target} onChange={(e) => setTarget(e.target.value)} className={field}>
                    {data.product.variants.map((v) => (
                      <option key={v.id} value={v.id}>{v.name} (now {v.inventory})</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor={`${ids}-dir`} className="block text-xs text-white/50 mb-1">Change</label>
                <select id={`${ids}-dir`} value={direction} onChange={(e) => setDirection(e.target.value as 'add' | 'take')} className={field}>
                  <option value="add">Add units (+)</option>
                  <option value="take">Take units (−)</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${ids}-units`} className="block text-xs text-white/50 mb-1">Units</label>
                <input id={`${ids}-units`} type="number" min={1} step={1} inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} className={field} required />
              </div>
              <div>
                <label htmlFor={`${ids}-reason`} className="block text-xs text-white/50 mb-1">Reason</label>
                <select id={`${ids}-reason`} value={reason} onChange={(e) => setReason(e.target.value as Reason)} className={field}>
                  {MANUAL.map((r) => (
                    <option key={r} value={r}>{REASONS[r]}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor={`${ids}-note`} className="block text-xs text-white/50 mb-1">Note (required)</label>
              <input id={`${ids}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Why — e.g. delivery received, damaged vial, recount" className={field} required />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-500 hover:bg-brand-400 disabled:opacity-60 text-sm font-medium text-white transition-colors">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save adjustment
              </button>
              {msg && (
                <p role={msg.kind === 'err' ? 'alert' : 'status'} className={`text-sm ${msg.kind === 'err' ? 'text-red-300' : 'text-emerald-300'}`}>{msg.text}</p>
              )}
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <caption className="sr-only">Stock history for {data.product.name}</caption>
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-white/40 border-b border-white/5">
                  <th className="py-2 pr-3 font-medium">When</th>
                  {sized && <th className="py-2 pr-3 font-medium">Size</th>}
                  <th className="py-2 pr-3 font-medium text-right">Change</th>
                  <th className="py-2 pr-3 font-medium text-right">Level after</th>
                  <th className="py-2 pr-3 font-medium">Reason</th>
                  <th className="py-2 font-medium">Note / by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-3 text-white/60 whitespace-nowrap">{new Date(m.createdAt).toLocaleString()}</td>
                    {sized && <td className="py-2 pr-3 text-white/70">{m.variantName ?? '—'}</td>}
                    <td className={`py-2 pr-3 text-right tabular-nums font-semibold ${m.delta > 0 ? 'text-emerald-300' : m.delta < 0 ? 'text-red-300' : 'text-white/50'}`}>
                      {m.delta > 0 ? `+${m.delta}` : m.delta}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{m.resultingLevel}</td>
                    <td className="py-2 pr-3">
                      {REASONS[m.reason]}
                      {m.orderId && (
                        <Link href={`/admin/orders/${m.orderId}`} className="ml-1 text-brand-400 hover:text-brand-300">
                          #{m.orderNumber ?? m.orderId.slice(0, 8)}
                        </Link>
                      )}
                    </td>
                    <td className="py-2 text-white/55">
                      {m.note && <span className="block">{m.note}</span>}
                      {m.actorEmail && <span className="block text-xs text-white/35">{m.actorEmail}</span>}
                    </td>
                  </tr>
                ))}
                {data.movements.length === 0 && (
                  <tr>
                    <td colSpan={sized ? 6 : 5} className="py-8 text-center text-white/35">
                      No stock changes recorded yet. Sales, adjustments and size edits will appear here.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {data.total > data.movements.length && (
              <p className="mt-2 text-xs text-white/40">
                Showing the latest {data.movements.length} of {data.total}.{' '}
                <Link href={`/admin/stock?productId=${productId}`} className="text-brand-400 hover:text-brand-300">See them all</Link>
              </p>
            )}
          </div>
        </>
      )}
    </div>
  )
}
