'use client'

import { useEffect, useState } from 'react'
import { History, RotateCcw } from 'lucide-react'

interface Entry {
  id: string
  at: string
  by: string
  size: string | null
  field: string
  from: number | string | null
  to: number | string | null
  source: string
  revertable: boolean
}

const FIELD: Record<string, string> = {
  price: 'Price',
  memberPrice: 'Member price',
  comparePrice: 'Compare at',
  salePrice: 'Sale price',
  supplierCost: 'Cost / vial',
  marketMedian: 'Market',
  wholesalePrice: 'Wholesale',
  supplierRef: 'Supplier ref',
}
const show = (v: unknown) => (typeof v === 'number' ? `$${(v / 100).toFixed(2)}` : v == null ? '—' : String(v))

/** Per-product price history (AuditLog price.change) with one-click revert. Admin only. */
export function PriceHistory({ productId, refreshKey, onReverted }: { productId: string; refreshKey: number; onReverted?: () => void }) {
  const [rows, setRows] = useState<Entry[] | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    fetch(`/api/admin/products/${productId}/price-history`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { history: [] }))
      .then((d) => live && setRows(d.history ?? []))
      .catch(() => live && setRows([]))
    return () => {
      live = false
    }
  }, [productId, refreshKey])

  const revert = async (e: Entry) => {
    if (!window.confirm(`Put ${FIELD[e.field] ?? e.field}${e.size ? ` (${e.size})` : ''} back to ${show(e.from)}?`)) return
    setBusy(e.id)
    const res = await fetch(`/api/admin/products/${productId}/price-history`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entryId: e.id }) })
    const d = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) return setMsg({ kind: 'err', text: d.error ?? 'Revert failed' })
    setMsg({ kind: 'ok', text: 'Reverted — live on the store now.' })
    onReverted?.()
  }

  return (
    <div className="glass rounded-2xl p-6 space-y-3" data-testid="price-history">
      <h2 className="font-semibold text-white/80 flex items-center gap-2"><History className="w-4 h-4 text-brand-400" /> Price history</h2>
      {msg && <p role={msg.kind === 'err' ? 'alert' : 'status'} className={`text-sm ${msg.kind === 'err' ? 'text-red-300' : 'text-emerald-300'}`}>{msg.text}</p>}
      {rows === null ? (
        <p className="text-sm text-white/40">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-white/40">No price changes recorded yet.</p>
      ) : (
        <ul className="divide-y divide-white/5 text-sm max-h-80 overflow-auto">
          {rows.map((e) => (
            <li key={e.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-white/40 text-xs w-36 shrink-0">{new Date(e.at).toLocaleString()}</span>
              <span className="text-white/80">{e.source.startsWith('derived from sizes') ? '“From” price (follows the sizes)' : FIELD[e.field] ?? e.field}{e.size ? <span className="text-white/45"> · {e.size}</span> : null}</span>
              <span className="text-white/40 line-through">{show(e.from)}</span>
              <span className="text-white">{show(e.to)}</span>
              <span className="text-white/35 text-xs">{e.by} · {e.source}</span>
              {e.revertable && (
                <button type="button" disabled={busy === e.id} onClick={() => revert(e)} className="ml-auto inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 disabled:opacity-40">
                  <RotateCcw className="w-3 h-3" /> Revert
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
