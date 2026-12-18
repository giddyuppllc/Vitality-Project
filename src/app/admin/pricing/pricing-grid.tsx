'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Download, Save, Search, Upload, X } from 'lucide-react'
import type { PricingRow } from '@/lib/admin/pricing-grid'

type Field = 'supplierCost' | 'marketMedian' | 'price' | 'memberPrice' | 'wholesalePrice'
const FIELDS: Field[] = ['supplierCost', 'marketMedian', 'price', 'memberPrice', 'wholesalePrice']
type Edits = Record<string, Partial<Record<Field, string>>>

const toDollars = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2))
const money = (c: number | null) => (c == null ? '—' : `$${(c / 100).toFixed(2)}`)
/** '' → null, bad → NaN, else cents */
const toCents = (s: string): number | null => {
  const t = s.trim().replace(/[$,]/g, '')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN
}

function stats(price: number | null, cost: number | null) {
  if (price == null || price <= 0 || cost == null) return null
  const profit = price - cost
  return { profit, margin: (profit / price) * 100, markup: cost > 0 ? (profit / cost) * 100 : null }
}

function Econ({ price, cost, retail }: { price: number | null; cost: number | null; retail?: number | null }) {
  const s = stats(price, cost)
  if (!s) return retail != null && price != null && price < retail ? <span className="text-white/40">{Math.round((1 - price / retail) * 100)}% off</span> : null
  const bad = s.profit < 0
  return (
    <span className={bad ? 'text-red-400' : 'text-white/50'}>
      {bad && <AlertTriangle className="inline w-3 h-3 mr-0.5 -mt-0.5" aria-label="Below cost" />}
      {money(s.profit)} · {s.margin.toFixed(0)}% margin
      {s.markup != null && <> · {s.markup.toFixed(0)}% markup</>}
      {retail != null && price != null && price < retail && <> · {Math.round((1 - price / retail) * 100)}% off</>}
    </span>
  )
}

export function PricingGrid({ initialRows }: { initialRows: PricingRow[] }) {
  const [rows, setRows] = useState(initialRows)
  const [edits, setEdits] = useState<Edits>({})
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'ACTIVE' | 'ALL'>('ACTIVE')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pct, setPct] = useState('20')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [preview, setPreview] = useState<null | { csv: string; changed: number; changes: Array<{ key: string; field: string; from: unknown; to: unknown }>; unmatched: string[] }>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const dirty = Object.keys(edits).length
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (status === 'ALL' || r.status === 'ACTIVE') &&
        (!s || `${r.productName} ${r.size ?? ''} ${r.sku ?? ''} ${r.supplierRef ?? ''}`.toLowerCase().includes(s)),
    )
  }, [rows, q, status])

  const value = (r: PricingRow, f: Field) => (edits[r.key]?.[f] ?? toDollars(r[f]))
  const cents = (r: PricingRow, f: Field) => {
    const e = edits[r.key]?.[f]
    return e === undefined ? r[f] : toCents(e)
  }
  const setCell = (key: string, f: Field, v: string) =>
    setEdits((prev) => {
      const row = rows.find((r) => r.key === key)!
      const next = { ...prev, [key]: { ...prev[key], [f]: v } }
      if (toCents(v) === row[f] || (v.trim() === '' && row[f] == null)) {
        delete next[key][f]
        if (!Object.keys(next[key]).length) delete next[key]
      }
      return next
    })

  const problems = (r: PricingRow): string | null => {
    for (const f of FIELDS) if (Number.isNaN(cents(r, f) as number)) return 'Not a valid amount'
    const price = cents(r, 'price')
    if (price == null || price <= 0) return 'Regular price is required'
    const m = cents(r, 'memberPrice')
    if (m != null && m > 0 && m >= price) return 'Member price must be below regular'
    return null
  }

  const bulk = (fn: (r: PricingRow) => Partial<Record<Field, string>>) => {
    const p = Number(pct)
    if (!Number.isFinite(p) || p < 0 || p >= 100) return setMsg({ kind: 'err', text: 'Enter a percentage between 0 and 99.' })
    const keys = selected.size ? [...selected] : shown.map((r) => r.key)
    for (const k of keys) {
      const r = rows.find((x) => x.key === k)!
      for (const [f, v] of Object.entries(fn(r))) setCell(k, f as Field, v as string)
    }
    setMsg({ kind: 'ok', text: `Updated ${keys.length} row${keys.length === 1 ? '' : 's'} — review, then Save.` })
  }

  const save = async () => {
    const bad = rows.filter((r) => edits[r.key] && problems(r))
    if (bad.length) return setMsg({ kind: 'err', text: `${bad[0].productName}${bad[0].size ? ` ${bad[0].size}` : ''}: ${problems(bad[0])}` })
    setSaving(true)
    setMsg(null)
    const payload = Object.entries(edits).map(([key, e]) => {
      const r = rows.find((x) => x.key === key)!
      const out: Record<string, unknown> = { productId: r.productId, variantId: r.variantId }
      for (const f of Object.keys(e) as Field[]) out[f] = f === 'price' ? (toCents(e[f]!) as number) : toCents(e[f]!)
      return out
    })
    const res = await fetch('/api/admin/pricing', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: payload }) })
    const d = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) return setMsg({ kind: 'err', text: d.error ?? 'Save failed' })
    const fresh = await fetch('/api/admin/pricing').then((r) => r.json())
    setRows(fresh.rows)
    setEdits({})
    setSelected(new Set())
    setMsg({ kind: 'ok', text: `Saved ${d.changed} change${d.changed === 1 ? '' : 's'}. Live on the store now.` })
  }

  const importFile = async (file: File) => {
    const csv = await file.text()
    const res = await fetch('/api/admin/pricing/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv }) })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return setMsg({ kind: 'err', text: d.error ?? 'Import failed' })
    setPreview({ csv, changed: d.changed, changes: d.changes, unmatched: d.unmatched ?? [] })
  }
  const applyImport = async () => {
    if (!preview) return
    const res = await fetch('/api/admin/pricing/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv: preview.csv, apply: true }) })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return setMsg({ kind: 'err', text: d.error ?? 'Import failed' })
    setRows((await fetch('/api/admin/pricing').then((r) => r.json())).rows)
    setEdits({})
    setPreview(null)
    setMsg({ kind: 'ok', text: `Imported ${d.changed} change${d.changed === 1 ? '' : 's'}.` })
  }
  const label = (key: string) => {
    const r = rows.find((x) => x.key === key)
    return r ? `${r.productName}${r.size ? ` ${r.size}` : ''}` : key
  }
  const fieldName: Record<string, string> = { price: 'Regular', memberPrice: 'Member', supplierCost: 'Cost', marketMedian: 'Market', wholesalePrice: 'Wholesale', supplierRef: 'Supplier ref' }
  const show = (v: unknown) => (typeof v === 'number' ? money(v) : v == null ? '—' : String(v))

  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.key))
  const input =
    'w-[5.5rem] px-2 py-1.5 rounded-md bg-white/[0.04] border border-white/10 text-base sm:text-sm text-right tabular-nums focus:outline-none focus:border-brand-400'

  return (
    <div className="space-y-4 pb-24">
      {/* Tools */}
      <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <label className="relative flex-1 min-w-[12rem]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, size, SKU" aria-label="Search products"
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm" />
        </label>
        <select value={status} onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'ALL')} aria-label="Which products"
          className="px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm">
          <option value="ACTIVE">Active products</option>
          <option value="ALL">All (incl. draft/archived)</option>
        </select>
        <a href="/api/admin/pricing?format=csv" className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-white/[0.06] text-sm hover:bg-white/10">
          <Download className="w-4 h-4" /> Export sheet
        </a>
        <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-white/[0.06] text-sm hover:bg-white/10">
          <Upload className="w-4 h-4" /> Import sheet
        </button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" data-testid="pricing-import"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = '' }} />
      </div>

      <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-white/60">{selected.size ? `${selected.size} selected:` : 'All shown rows:'}</span>
        <input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" aria-label="Percent"
          className="w-16 px-2 py-1.5 rounded-md bg-white/[0.04] border border-white/10 text-base sm:text-sm text-right" />
        <span className="text-white/60">%</span>
        <button type="button" className="px-3 min-h-[36px] rounded-lg bg-white/[0.06] hover:bg-white/10"
          onClick={() => bulk((r) => { const p = cents(r, 'price'); return p ? { memberPrice: toDollars(Math.round(p * (1 - Number(pct) / 100))) } : {} })}>
          Member = regular − %
        </button>
        <button type="button" className="px-3 min-h-[36px] rounded-lg bg-white/[0.06] hover:bg-white/10"
          onClick={() => bulk((r) => { const c = cents(r, 'supplierCost'); return c ? { wholesalePrice: toDollars(Math.round(c * (1 + Number(pct) / 100))) } : {} })}>
          Wholesale = cost + % markup
        </button>
        <button type="button" className="px-3 min-h-[36px] rounded-lg bg-white/[0.06] hover:bg-white/10"
          onClick={() => bulk((r) => { const p = cents(r, 'price'); return p ? { wholesalePrice: toDollars(Math.round(p * (1 - Number(pct) / 100))) } : {} })}>
          Wholesale = regular − %
        </button>
        <button type="button" className="px-3 min-h-[36px] rounded-lg bg-white/[0.06] hover:bg-white/10" onClick={() => bulk(() => ({ memberPrice: '' }))}>
          Clear member price
        </button>
      </div>

      {msg && (
        <div role={msg.kind === 'err' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${msg.kind === 'err' ? 'bg-red-500/10 text-red-300 border border-red-500/30' : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'}`}>
          {msg.text}
        </div>
      )}

      {preview && (
        <div className="glass rounded-2xl p-4 space-y-3 border border-brand-400/30" data-testid="import-preview">
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold">Import preview — {preview.changed} change{preview.changed === 1 ? '' : 's'}, nothing saved yet</p>
            <button type="button" onClick={() => setPreview(null)} aria-label="Cancel import" className="p-2 text-white/50 hover:text-white"><X className="w-4 h-4" /></button>
          </div>
          {preview.unmatched.length > 0 && <p className="text-sm text-amber-300">Not matched (skipped): {preview.unmatched.slice(0, 8).join('; ')}{preview.unmatched.length > 8 ? '…' : ''}</p>}
          <ul className="max-h-64 overflow-auto text-sm divide-y divide-white/5">
            {preview.changes.map((c, i) => (
              <li key={i} className="py-1.5 flex flex-wrap gap-x-2"><span className="text-white/80">{label(c.key)}</span><span className="text-white/50">{fieldName[c.field] ?? c.field}</span><span className="text-white/40 line-through">{show(c.from)}</span><span className="text-white">{show(c.to)}</span></li>
            ))}
          </ul>
          <button type="button" onClick={applyImport} disabled={!preview.changed} className="min-h-[44px] px-4 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white text-sm font-semibold">
            Apply {preview.changed} change{preview.changed === 1 ? '' : 's'}
          </button>
        </div>
      )}

      {/* Sheet */}
      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full text-sm min-w-[980px]" data-testid="pricing-table">
          <thead className="text-left text-xs uppercase tracking-wider text-white/45 border-b border-white/10">
            <tr>
              <th className="p-3 w-8"><input type="checkbox" aria-label="Select all shown" checked={allShownSelected} onChange={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((r) => r.key)))} /></th>
              <th className="p-3 sticky left-0 bg-dark-800/95 z-10">Product</th>
              <th className="p-3 text-right">Your cost</th>
              <th className="p-3 text-right">Market median</th>
              <th className="p-3 text-right">Regular</th>
              <th className="p-3 text-right">Member</th>
              <th className="p-3 text-right">Wholesale</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {shown.map((r) => {
              const err = edits[r.key] ? problems(r) : null
              const cost = cents(r, 'supplierCost')
              const price = cents(r, 'price')
              return (
                <tr key={r.key} className={edits[r.key] ? 'bg-brand-500/[0.06]' : ''} data-testid={`row-${r.slug}-${(r.size ?? '').replace(/\s/g, '')}`}>
                  <td className="p-3 align-top"><input type="checkbox" aria-label={`Select ${r.productName} ${r.size ?? ''}`} checked={selected.has(r.key)} onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n })} /></td>
                  <td className="p-3 align-top sticky left-0 bg-dark-800/95 z-10 min-w-[12rem]">
                    <Link href={`/admin/products/${r.productId}/edit`} className="font-medium hover:text-brand-300">{r.productName}</Link>
                    <div className="text-xs text-white/45">{[r.size, r.sku, r.supplierRef && `supplier ${r.supplierRef}`, r.status !== 'ACTIVE' && r.status.toLowerCase()].filter(Boolean).join(' · ')}</div>
                    {err && <div className="text-xs text-red-400 mt-1">{err}</div>}
                  </td>
                  {(['supplierCost', 'marketMedian', 'price', 'memberPrice', 'wholesalePrice'] as Field[]).map((f) => (
                    <td key={f} className="p-3 align-top text-right">
                      <input className={input} inputMode="decimal" value={value(r, f)} placeholder="—" aria-label={`${fieldName[f]} price for ${r.productName} ${r.size ?? ''}`}
                        onChange={(e) => setCell(r.key, f, e.target.value)} />
                      <div className="text-[11px] mt-1 leading-tight max-w-[11rem] ml-auto">
                        {f === 'price' && <Econ price={price} cost={cost} />}
                        {f === 'memberPrice' && <Econ price={cents(r, 'memberPrice')} cost={cost} retail={price} />}
                        {f === 'wholesalePrice' && <Econ price={cents(r, 'wholesalePrice')} cost={cost} retail={price} />}
                        {f === 'marketMedian' && price != null && cents(r, 'marketMedian') != null && (
                          <span className="text-white/40">regular is {Math.round(((price - (cents(r, 'marketMedian') as number)) / (cents(r, 'marketMedian') as number)) * 100)}% vs market</span>
                        )}
                      </div>
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Save bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-dark-900/95 backdrop-blur p-3 lg:pl-72">
        <div className="flex items-center justify-between gap-3 max-w-6xl mx-auto">
          <span className="text-sm text-white/60">{dirty ? `${dirty} row${dirty === 1 ? '' : 's'} changed` : 'No unsaved changes'}</span>
          <div className="flex gap-2">
            {dirty > 0 && <button type="button" onClick={() => setEdits({})} className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] text-sm">Discard</button>}
            <button type="button" onClick={save} disabled={!dirty || saving} className="min-h-[44px] px-5 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-2">
              <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
