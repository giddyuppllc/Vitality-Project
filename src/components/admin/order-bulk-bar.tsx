'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Download, Printer, Truck, X } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'

/**
 * Bulk actions for /admin/orders. Rows carry
 * <input type="checkbox" data-order-select value={id}>; this bar tracks them
 * (plus the header "select all" box) and offers: print packing slips, export
 * the selection, and move to Processing / Shipped / Delivered via
 * POST /api/admin/orders/bulk (each order runs through the normal order
 * update, so customers get the usual status emails once).
 */
type BulkStatus = 'PROCESSING' | 'SHIPPED' | 'DELIVERED'
const LABEL: Record<BulkStatus, string> = { PROCESSING: 'Processing', SHIPPED: 'Shipped', DELIVERED: 'Delivered' }

function boxes() {
  return Array.from(document.querySelectorAll<HTMLInputElement>('input[data-order-select]'))
}

export function OrderBulkBar() {
  const router = useRouter()
  const [ids, setIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const sync = useCallback(() => {
    const all = boxes()
    const picked = all.filter((b) => b.checked).map((b) => b.value)
    setIds(picked)
    const head = document.querySelector<HTMLInputElement>('input[data-order-select-all]')
    if (head) {
      head.checked = all.length > 0 && picked.length === all.length
      head.indeterminate = picked.length > 0 && picked.length < all.length
    }
  }, [])

  useEffect(() => {
    const onChange = (e: Event) => {
      const t = e.target as HTMLElement | null
      if (!t) return
      if (t.matches('input[data-order-select-all]')) {
        const on = (t as HTMLInputElement).checked
        boxes().forEach((b) => (b.checked = on))
        sync()
      } else if (t.matches('input[data-order-select]')) sync()
    }
    document.addEventListener('change', onChange)
    sync()
    return () => document.removeEventListener('change', onChange)
  }, [sync])

  const clear = () => {
    boxes().forEach((b) => (b.checked = false))
    sync()
  }

  const setStatus = async (status: BulkStatus) => {
    const extra = status === 'SHIPPED' ? '\n\nEach customer gets the "shipped" email. Orders without a tracking number are emailed without a tracking link — add tracking first where you have it.' : ''
    if (!window.confirm(`Mark ${ids.length} order${ids.length === 1 ? '' : 's'} as ${LABEL[status]}?${extra}`)) return
    setBusy(true)
    setMsg(null)
    const r = await adminFetch<{ updated: number; failed: number; results: Array<{ ok: boolean; error?: string }> }>('/api/admin/orders/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, status }),
    })
    setBusy(false)
    if (!r.ok) {
      setMsg({ kind: 'err', text: r.error })
      return
    }
    const firstErr = r.data.results.find((x) => !x.ok)?.error
    setMsg(
      r.data.failed
        ? { kind: 'err', text: `${r.data.updated} updated, ${r.data.failed} not updated${firstErr ? ` (${firstErr})` : ''}.` }
        : { kind: 'ok', text: `${r.data.updated} order${r.data.updated === 1 ? '' : 's'} marked ${LABEL[status]}.` },
    )
    clear()
    router.refresh()
  }

  if (ids.length === 0 && !msg) return null

  const list = ids.join(',')
  return (
    <div className="sticky top-14 lg:top-2 z-30 mb-3 glass rounded-xl border border-brand-400/30 px-4 py-3 flex flex-wrap items-center gap-2 text-sm" role="region" aria-label="Bulk order actions">
      {ids.length > 0 ? (
        <>
          <span className="font-semibold mr-1">{ids.length} selected</span>
          <a href={`/api/admin/orders/packing-slips?ids=${list}&print=1`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10">
            <Printer className="w-4 h-4" /> Packing slips
          </a>
          <a href={`/api/admin/orders/export?ids=${list}`} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10">
            <Download className="w-4 h-4" /> Export selected
          </a>
          <span className="text-white/30 px-1">Mark as</span>
          {(Object.keys(LABEL) as BulkStatus[]).map((s) => (
            <button key={s} type="button" disabled={busy} onClick={() => setStatus(s)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 hover:border-brand-400/50 hover:bg-brand-500/10 disabled:opacity-50">
              {s === 'SHIPPED' ? <Truck className="w-4 h-4" /> : null}
              {LABEL[s]}
            </button>
          ))}
          <button type="button" onClick={clear} className="ml-auto p-1.5 text-white/40 hover:text-white" aria-label="Clear selection">
            <X className="w-4 h-4" />
          </button>
        </>
      ) : null}
      {msg ? (
        <span role="status" className={`w-full text-xs ${msg.kind === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
          {msg.text}
          {ids.length === 0 ? (
            <button type="button" onClick={() => setMsg(null)} className="ml-2 underline text-white/50">
              Dismiss
            </button>
          ) : null}
        </span>
      ) : null}
    </div>
  )
}
