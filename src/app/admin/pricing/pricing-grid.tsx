'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronDown, ChevronUp, Download, Loader2, RotateCcw, Save, Search, Upload, Wand2, X } from 'lucide-react'
import { RestoreDraftBar, SaveStatus, UnsavedBadge, adminRequest, requestReauth, useDraft, useLeaveWarning, type SaveState } from '@/components/admin/save-guard'
import type { PricingRow } from '@/lib/admin/pricing-grid'
import {
  KIT_SIZE,
  MARKUP_PRESETS,
  belowCost,
  belowRetail,
  kitFromVial,
  marginOf,
  markupOf,
  pctOff,
  priceFromMarkup,
  profitOf,
  stepPrice,
  vialFromKit,
  type Rounding,
} from '@/lib/admin/markup'

type Field = 'supplierCost' | 'marketMedian' | 'price' | 'memberPrice' | 'wholesalePrice'
type PriceField = 'price' | 'memberPrice' | 'wholesalePrice'
const FIELDS: Field[] = ['supplierCost', 'marketMedian', 'price', 'memberPrice', 'wholesalePrice']
const PRICE_FIELDS: PriceField[] = ['price', 'memberPrice', 'wholesalePrice']
type Edits = Record<string, Partial<Record<Field, string>>>
/** Per edited cell, the stored value the sheet showed when the edit began (stale-form check). */
type Base = Record<string, Partial<Record<Field, number | null>>>
type Draft = { edits: Edits; base: Base }

const toDollars = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2))
const money = (c: number | null | undefined) => (c == null ? '—' : `${c < 0 ? '−' : ''}$${(Math.abs(c) / 100).toFixed(2)}`)
const pct = (n: number | null) => (n == null ? '—' : `${Number.isInteger(n) ? n : n.toFixed(1)}%`)
/** '' → null, bad → NaN, else cents */
const toCents = (s: string): number | null => {
  const t = s.trim().replace(/[$,]/g, '')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN
}
const okCents = (c: number | null) => (c != null && !Number.isNaN(c) ? c : null)

const fieldName: Record<string, string> = {
  price: 'Store price',
  memberPrice: 'Member',
  supplierCost: 'Cost / vial',
  marketMedian: 'Market',
  wholesalePrice: 'Wholesale',
  supplierRef: 'Supplier ref',
}
const fieldsWord = (fields: string[]) => {
  const names = fields.map((f) => (fieldName[f] ?? f).toLowerCase())
  return names.length ? `${names.join(', ')}:` : ''
}
const rowLabel = (r: PricingRow) => `${r.productName}${r.size ? ` ${r.size}` : ''}`

type BulkAction = 'price-markup' | 'member-markup' | 'wholesale-markup' | 'member-below' | 'wholesale-below' | 'member-clear'
const BULK: Record<BulkAction, { label: string; needsPct: boolean }> = {
  'price-markup': { label: 'Store price = cost + markup %', needsPct: true },
  'member-markup': { label: 'Member = cost + markup %', needsPct: true },
  'wholesale-markup': { label: 'Wholesale = cost + markup %', needsPct: true },
  'member-below': { label: 'Member = % below store price', needsPct: true },
  'wholesale-below': { label: 'Wholesale = % below store price', needsPct: true },
  'member-clear': { label: 'Clear member price (tier % applies)', needsPct: false },
}

type Change = { key: string; field: string; from: unknown; to: unknown }
type Refusal = { key: string; label: string; fields: string[]; reason: string }

export function PricingGrid({ initialRows, initialQuery = '' }: { initialRows: PricingRow[]; initialQuery?: string }) {
  const [rows, setRows] = useState(initialRows)
  const [edits, setEdits] = useState<Edits>({})
  const [base, setBase] = useState<Base>({})
  /** Rows the server refused because someone saved them after this sheet loaded. */
  const [refused, setRefused] = useState<Record<string, string>>({})
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' })
  const [kitDraft, setKitDraft] = useState<Record<string, string>>({})
  const [q, setQ] = useState(initialQuery)
  const [status, setStatus] = useState<'ACTIVE' | 'ALL'>('ACTIVE')
  const [category, setCategory] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [rounding, setRounding] = useState<Rounding>('99')
  const [bulkAction, setBulkAction] = useState<BulkAction>('member-below')
  const [bulkPct, setBulkPct] = useState('10')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [savePreview, setSavePreview] = useState<null | { payload: Record<string, unknown>[]; changes: Change[]; refused: Refusal[] }>(null)
  const [preview, setPreview] = useState<null | { csv: string; changed: number; changes: Change[]; unmatched: string[] }>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows])
  const categories = useMemo(() => [...new Set(rows.map((r) => r.category).filter(Boolean) as string[])].sort(), [rows])

  const dirty = Object.keys(edits).length
  const cellCount = Object.values(edits).reduce((n, e) => n + Object.keys(e).length, 0)
  useLeaveWarning(dirty > 0, 'You have unsaved price changes. Leave the pricing sheet without saving?')
  // Every keystroke is kept on this device until it is saved or discarded.
  const draft = useDraft<Draft>('pricing-sheet', { edits, base }, (d) => !Object.keys(d.edits).length)
  const restoreDraft = () => {
    const d = draft.restore()
    if (!d) return
    const known = Object.fromEntries(Object.entries(d.edits).filter(([k]) => byKey.has(k)))
    setEdits((cur) => ({ ...known, ...cur }))
    setBase((cur) => ({ ...Object.fromEntries(Object.entries(d.base ?? {}).filter(([k]) => byKey.has(k))), ...cur }))
    const lost = Object.keys(d.edits).length - Object.keys(known).length
    setMsg({ kind: 'ok', text: `Restored ${Object.keys(known).length} edited row${Object.keys(known).length === 1 ? '' : 's'}${lost ? ` (${lost} no longer exist)` : ''}. Review, then Save.` })
  }
  useEffect(() => {
    if (saveState.kind !== 'saved') return
    const t = setTimeout(() => setSaveState({ kind: 'idle' }), 6000)
    return () => clearTimeout(t)
  }, [saveState])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (status === 'ALL' || r.status === 'ACTIVE') &&
        (!category || r.category === category) &&
        (!s || `${r.productName} ${r.size ?? ''} ${r.sku ?? ''} ${r.supplierRef ?? ''} ${r.category ?? ''}`.toLowerCase().includes(s)),
    )
  }, [rows, q, status, category])

  const value = (r: PricingRow, f: Field) => edits[r.key]?.[f] ?? toDollars(r[f])
  const cents = (r: PricingRow, f: Field): number | null => {
    const e = edits[r.key]?.[f]
    return e === undefined ? r[f] : toCents(e)
  }

  /** Stage edits for many cells at once (one state update). */
  const stage = (updates: Array<{ key: string; field: Field; value: string }>) => {
    setBase((prev) => {
      let next = prev
      for (const { key, field } of updates) {
        const row = byKey.get(key)
        if (!row || (next[key] && field in next[key])) continue
        if (next === prev) next = { ...prev }
        next[key] = { ...next[key], [field]: row[field] }
      }
      return next
    })
    setEdits((prev) => {
      const next: Edits = { ...prev }
      for (const { key, field, value: v } of updates) {
        const row = byKey.get(key)
        if (!row) continue
        next[key] = { ...next[key], [field]: v }
        if (toCents(v) === row[field] || (v.trim() === '' && row[field] == null)) {
          delete next[key][field]
          if (!Object.keys(next[key]).length) delete next[key]
        }
      }
      return next
    })
  }
  const setCell = (key: string, field: Field, v: string) => stage([{ key, field, value: v }])

  const setVial = (key: string, v: string) => {
    setKitDraft((d) => {
      const n = { ...d }
      delete n[key]
      return n
    })
    setCell(key, 'supplierCost', v)
  }
  const setKit = (key: string, v: string) => {
    setKitDraft((d) => ({ ...d, [key]: v }))
    const c = toCents(v)
    setCell(key, 'supplierCost', c == null ? '' : Number.isNaN(c) ? v : toDollars(vialFromKit(c)))
  }
  const kitValue = (r: PricingRow) => {
    if (kitDraft[r.key] !== undefined) return kitDraft[r.key]
    const vial = okCents(cents(r, 'supplierCost'))
    return vial == null ? '' : toDollars(kitFromVial(vial))
  }

  const problems = (r: PricingRow): string | null => {
    for (const f of FIELDS) if (Number.isNaN(cents(r, f) as number)) return 'Not a valid amount'
    const price = cents(r, 'price')
    if (price == null || price <= 0) return 'Store price is required'
    const m = cents(r, 'memberPrice')
    if (m != null && m > 0 && m >= price) return 'Member price must be below the store price'
    return null
  }

  /** Every price (after edits) that is below its cost. */
  const lossRows = useMemo(() => {
    const out: Array<{ r: PricingRow; field: PriceField }> = []
    for (const r of rows) {
      const cost = okCents(cents(r, 'supplierCost'))
      for (const f of PRICE_FIELDS) if (belowCost(okCents(cents(r, f)), cost)) out.push({ r, field: f })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, edits])

  const scopeKeys = () => (selected.size ? [...selected] : shown.map((r) => r.key))

  const runBulk = () => {
    const def = BULK[bulkAction]
    const p = Number(bulkPct)
    if (def.needsPct && (!Number.isFinite(p) || p < -99 || p > 1000)) return setMsg({ kind: 'err', text: 'Enter a percentage.' })
    if (bulkAction.endsWith('-below') && (p <= 0 || p >= 100)) return setMsg({ kind: 'err', text: 'A % below the store price must be between 1 and 99.' })
    const updates: Array<{ key: string; field: Field; value: string }> = []
    let skipped = 0
    for (const k of scopeKeys()) {
      const r = byKey.get(k)
      if (!r) continue
      const cost = okCents(cents(r, 'supplierCost'))
      const price = okCents(cents(r, 'price'))
      const push = (field: Field, c: number) => (c > 0 ? updates.push({ key: k, field, value: toDollars(c) }) : skipped++)
      switch (bulkAction) {
        case 'price-markup':
        case 'member-markup':
        case 'wholesale-markup': {
          const field = bulkAction === 'price-markup' ? 'price' : bulkAction === 'member-markup' ? 'memberPrice' : 'wholesalePrice'
          if (!cost) {
            skipped++
            break
          }
          push(field, priceFromMarkup(cost, p, rounding))
          break
        }
        case 'member-below':
        case 'wholesale-below':
          if (!price) {
            skipped++
            break
          }
          push(bulkAction === 'member-below' ? 'memberPrice' : 'wholesalePrice', belowRetail(price, p, rounding))
          break
        case 'member-clear':
          updates.push({ key: k, field: 'memberPrice', value: '' })
      }
    }
    stage(updates)
    const n = new Set(updates.map((u) => u.key)).size
    setMsg({
      kind: 'ok',
      text: `Staged ${updates.length} price${updates.length === 1 ? '' : 's'} on ${n} row${n === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped: no cost or price to work from)` : ''}. Nothing is live yet — review, then Save.`,
    })
  }

  const buildPayload = () =>
    Object.entries(edits).map(([key, e]) => {
      const r = byKey.get(key)!
      const out: Record<string, unknown> = { productId: r.productId, variantId: r.variantId }
      const expected: Record<string, number | null> = {}
      for (const f of Object.keys(e) as Field[]) {
        out[f] = toCents(e[f]!)
        // What the sheet showed when this cell's edit began.
        expected[f] = base[key] && f in base[key] ? (base[key][f] as number | null) : r[f]
      }
      out.expected = expected
      return out
    })

  const sessionLost = (retry: () => unknown) => {
    setSaveState({ kind: 'error', text: 'Not saved — your sign-in expired. Your edits are kept; sign in again to retry.' })
    requestReauth(retry)
  }

  /** Save step 1: server dry run (same transaction, rolled back) → preview. */
  const reviewSave = async (): Promise<void> => {
    const bad = rows.filter((r) => edits[r.key] && problems(r))
    if (bad.length) return setMsg({ kind: 'err', text: `${rowLabel(bad[0])}: ${problems(bad[0])}` })
    setSaving(true)
    setMsg(null)
    setSaveState({ kind: 'saving', text: 'Checking changes…' })
    const payload = buildPayload()
    const r = await adminRequest<{ changes?: Change[]; refused?: Refusal[] }>('/api/admin/pricing', { method: 'PATCH', body: JSON.stringify({ rows: payload, dryRun: true }) })
    setSaving(false)
    if (r.authLost) return sessionLost(reviewSave)
    if (!r.ok) {
      setSaveState({ kind: 'error', text: r.data.error ?? 'Could not check the changes' })
      return setMsg({ kind: 'err', text: r.data.error ?? 'Could not check the changes' })
    }
    setSaveState({ kind: 'idle' })
    markRefused(r.data.refused ?? [])
    setSavePreview({ payload, changes: r.data.changes ?? [], refused: r.data.refused ?? [] })
  }

  const markRefused = (list: Refusal[]) =>
    setRefused((cur) => {
      const next = { ...cur }
      for (const x of list) next[x.key] = `${fieldsWord(x.fields)} ${x.reason}`
      return next
    })

  const reloadRows = async () => {
    const r = await adminRequest<{ rows: PricingRow[] }>('/api/admin/pricing')
    if (r.ok && Array.isArray(r.data.rows)) {
      setRows(r.data.rows)
      return r.data.rows
    }
    return null
  }

  /** A refused row: take the current stored values as the new starting point (edits stay). */
  const acceptCurrent = async (keys: string[]) => {
    const fresh = await reloadRows()
    if (!fresh) return setMsg({ kind: 'err', text: 'Could not reload the sheet — try again.' })
    setBase((cur) => {
      const n = { ...cur }
      for (const k of keys) delete n[k]
      return n
    })
    setRefused((cur) => {
      const n = { ...cur }
      for (const k of keys) delete n[k]
      return n
    })
    setMsg({ kind: 'ok', text: 'Reloaded the current values. Your edits are still staged on top — check them, then Save.' })
  }

  /** Save step 2: apply for real (audited, store cache refreshed). */
  const applySave = async () => {
    if (!savePreview) return
    setSaving(true)
    setSaveState({ kind: 'saving', text: `Saving ${savePreview.changes.length} change${savePreview.changes.length === 1 ? '' : 's'}…` })
    const r = await adminRequest<{ changed?: number; refused?: Refusal[]; partial?: boolean; chunks?: Array<{ fromRow: number; toRow: number; ok: boolean }> }>('/api/admin/pricing', { method: 'PATCH', body: JSON.stringify({ rows: savePreview.payload }) })
    setSaving(false)
    if (r.authLost) {
      setSavePreview(null)
      return sessionLost(() => reviewSave())
    }
    if (!r.ok && !r.data.partial) {
      setSaveState({ kind: 'error', text: r.data.error ?? 'Save failed' })
      return setMsg({ kind: 'err', text: `${r.data.error ?? 'Save failed'} Your edits are still here.` })
    }
    // Saved (fully, or some chunks): drop exactly the edits that are now stored.
    const fresh = (await reloadRows()) ?? rows
    const freshBy = new Map(fresh.map((x) => [x.key, x]))
    const refusedNow = r.data.refused ?? []
    const refusedKeys = new Set(refusedNow.map((x) => x.key))
    setEdits((cur) => {
      const next: Edits = {}
      for (const [k, e] of Object.entries(cur)) {
        const row = freshBy.get(k)
        if (!row) continue
        const keep: Partial<Record<Field, string>> = {}
        for (const f of Object.keys(e) as Field[]) {
          const stored = toCents(e[f]!) === row[f] || (e[f]!.trim() === '' && row[f] == null)
          if (refusedKeys.has(k) || !stored) keep[f] = e[f]
        }
        if (Object.keys(keep).length) next[k] = keep
      }
      return next
    })
    setBase((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => refusedKeys.has(k))))
    setKitDraft({})
    setSelected(new Set())
    setSavePreview(null)
    markRefused(refusedNow)
    const n = r.data.changed ?? 0
    if (!r.ok) {
      setSaveState({ kind: 'error', text: r.data.error ?? 'Part of the save failed' })
      return setMsg({ kind: 'err', text: `${r.data.error} The rows that did not save are still highlighted with your edits.` })
    }
    setSaveState({ kind: 'saved', text: `Saved ${n} change${n === 1 ? '' : 's'}` })
    setMsg(
      refusedNow.length
        ? { kind: 'err', text: `Saved ${n} change${n === 1 ? '' : 's'}. ${refusedNow.length} row${refusedNow.length === 1 ? ' was' : 's were'} NOT saved because ${refusedNow.length === 1 ? 'it' : 'they'} changed since you opened the sheet: ${refusedNow.map((x) => x.label).join(', ')}. Your edits are kept — press “Reload current values” on ${refusedNow.length === 1 ? 'it' : 'each'}, check, then Save again.` }
        : { kind: 'ok', text: `✓ Saved ${n} change${n === 1 ? '' : 's'}. Live on the store now.` },
    )
  }

  const importFile = async (file: File): Promise<void> => {
    const csv = await file.text()
    setSaveState({ kind: 'saving', text: 'Reading the CSV…' })
    const r = await adminRequest<{ changed: number; changes: Change[]; unmatched?: string[] }>('/api/admin/pricing/import', { method: 'POST', body: JSON.stringify({ csv }) })
    if (r.authLost) return sessionLost(() => importFile(file))
    if (!r.ok) {
      setSaveState({ kind: 'error', text: r.data.error ?? 'Import failed' })
      return setMsg({ kind: 'err', text: r.data.error ?? 'Import failed' })
    }
    setSaveState({ kind: 'idle' })
    setPreview({ csv, changed: r.data.changed, changes: r.data.changes, unmatched: r.data.unmatched ?? [] })
  }
  const applyImport = async (): Promise<void> => {
    if (!preview) return
    setSaving(true)
    setSaveState({ kind: 'saving', text: `Importing ${preview.changed} change${preview.changed === 1 ? '' : 's'}…` })
    const r = await adminRequest<{ changed?: number; partial?: boolean }>('/api/admin/pricing/import', { method: 'POST', body: JSON.stringify({ csv: preview.csv, apply: true }) })
    setSaving(false)
    if (r.authLost) return sessionLost(applyImport)
    if (!r.ok && !r.data.partial) {
      setSaveState({ kind: 'error', text: r.data.error ?? 'Import failed' })
      return setMsg({ kind: 'err', text: r.data.error ?? 'Import failed' })
    }
    await reloadRows()
    setPreview(null)
    if (!r.ok) {
      setSaveState({ kind: 'error', text: 'Part of the import failed' })
      return setMsg({ kind: 'err', text: r.data.error ?? 'Part of the import failed' })
    }
    setSaveState({ kind: 'saved', text: `Imported ${r.data.changed} change${r.data.changed === 1 ? '' : 's'}` })
    setMsg({ kind: 'ok', text: `✓ Imported ${r.data.changed} change${r.data.changed === 1 ? '' : 's'}. Live on the store now.` })
  }
  const label = (key: string) => {
    const r = byKey.get(key)
    return r ? rowLabel(r) : key
  }
  const show = (v: unknown) => (typeof v === 'number' ? money(v) : v == null ? '—' : String(v))
  /** A previewed change that lands below cost. */
  const changeIsLoss = (c: Change) => {
    const r = byKey.get(c.key)
    if (!r || !PRICE_FIELDS.includes(c.field as PriceField) || typeof c.to !== 'number') return false
    return belowCost(c.to, okCents(cents(r, 'supplierCost')))
  }

  const toggle = (key: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.key))
  const cellProps = { cents, value, setCell, rounding }

  return (
    <div className="space-y-4 pb-28">
      {draft.pending && (
        <RestoreDraftBar savedAt={draft.pending.savedAt} what="price changes" onRestore={restoreDraft} onDiscard={draft.discard} />
      )}
      {/* Find */}
      <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <label className="relative flex-1 min-w-[12rem]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, size, SKU" aria-label="Search products"
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm" />
        </label>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category"
          className="flex-1 sm:flex-none px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'ALL')} aria-label="Which products"
          className="flex-1 sm:flex-none px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm">
          <option value="ACTIVE">Active products</option>
          <option value="ALL">All (incl. draft/archived)</option>
        </select>
        <div className="flex gap-2">
          <a href="/api/admin/pricing?format=csv" className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-white/[0.06] text-sm hover:bg-white/10">
            <Download className="w-4 h-4" /> Export
          </a>
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-white/[0.06] text-sm hover:bg-white/10">
            <Upload className="w-4 h-4" /> Import
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" data-testid="pricing-import"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = '' }} />
      </div>

      {/* Bulk + rounding */}
      <div className="glass rounded-2xl p-4 space-y-3 text-sm" data-testid="bulk-tools">
        <div className="flex flex-wrap items-center gap-2">
          <Wand2 className="w-4 h-4 text-brand-400" aria-hidden="true" />
          <span className="text-white/70 font-medium">{selected.size ? `${selected.size} selected row${selected.size === 1 ? '' : 's'}` : `All ${shown.length} shown row${shown.length === 1 ? '' : 's'}`}</span>
          {selected.size > 0 && <button type="button" onClick={() => setSelected(new Set())} className="text-xs text-white/50 underline">clear selection</button>}
          <span className="ml-auto inline-flex items-center gap-2">
            <span className="text-white/50 text-xs">Price endings</span>
            <span className="inline-flex rounded-lg bg-white/[0.04] border border-white/10 p-0.5" role="radiogroup" aria-label="Price endings">
              {(['99', '00', 'none'] as Rounding[]).map((r) => (
                <button key={r} type="button" role="radio" aria-checked={rounding === r} onClick={() => setRounding(r)}
                  className={`px-2.5 min-h-[32px] rounded-md text-xs ${rounding === r ? 'bg-brand-500 text-white' : 'text-white/60 hover:text-white'}`}>
                  {r === '99' ? '.99' : r === '00' ? '.00' : 'exact'}
                </button>
              ))}
            </span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={bulkAction} onChange={(e) => setBulkAction(e.target.value as BulkAction)} aria-label="Bulk rule"
            className="px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm flex-1 min-w-[14rem]">
            {(Object.keys(BULK) as BulkAction[]).map((a) => <option key={a} value={a}>{BULK[a].label}</option>)}
          </select>
          {BULK[bulkAction].needsPct && (
            <span className="inline-flex items-center gap-1">
              <input value={bulkPct} onChange={(e) => setBulkPct(e.target.value)} inputMode="decimal" aria-label="Percent"
                className="w-20 px-2 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm text-right" />
              <span className="text-white/60">%</span>
              {bulkAction.endsWith('-markup') && (
                <select value="" onChange={(e) => e.target.value && setBulkPct(e.target.value)} aria-label="Markup presets"
                  className="px-2 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm">
                  <option value="">presets</option>
                  {MARKUP_PRESETS.map((m) => <option key={m} value={m}>{m}%</option>)}
                </select>
              )}
            </span>
          )}
          <button type="button" onClick={runBulk} className="min-h-[40px] px-4 rounded-lg bg-white/[0.08] hover:bg-white/15 font-medium">
            Stage for {selected.size || shown.length} row{(selected.size || shown.length) === 1 ? '' : 's'}
          </button>
        </div>
        <p className="text-xs text-white/40">
          Staged prices are highlighted and nothing goes live until you press Save and confirm the preview. Markup is over
          the cost per vial; a kit is {KIT_SIZE} vials.
        </p>
      </div>

      {lossRows.length > 0 && (
        <div role="alert" className="rounded-xl px-4 py-3 text-sm bg-red-500/10 text-red-300 border border-red-500/40 flex gap-2" data-testid="below-cost-warning">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            <strong>{lossRows.length} price{lossRows.length === 1 ? ' is' : 's are'} below cost:</strong>{' '}
            {lossRows.slice(0, 6).map(({ r, field }) => `${rowLabel(r)} (${fieldName[field].toLowerCase()})`).join(', ')}
            {lossRows.length > 6 ? '…' : ''}
          </span>
        </div>
      )}

      {msg && (
        <div role={msg.kind === 'err' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${msg.kind === 'err' ? 'bg-red-500/10 text-red-300 border border-red-500/30' : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'}`}>
          {msg.text}
        </div>
      )}

      {preview && (
        <ChangeList
          title={`Import preview — ${preview.changed} change${preview.changed === 1 ? '' : 's'}, nothing saved yet`}
          testId="import-preview"
          changes={preview.changes}
          note={preview.unmatched.length > 0 ? `Not matched (skipped): ${preview.unmatched.slice(0, 8).join('; ')}${preview.unmatched.length > 8 ? '…' : ''}` : null}
          label={label} show={show} isLoss={changeIsLoss}
          onCancel={() => setPreview(null)} onApply={applyImport} applying={saving}
        />
      )}

      {/* Sheet — table on wide screens */}
      <div className="glass rounded-2xl overflow-x-auto hidden md:block">
        <table className="w-full text-sm min-w-[1060px]" data-testid="pricing-table">
          <thead className="text-left text-xs uppercase tracking-wider text-white/45 border-b border-white/10">
            <tr>
              <th className="px-2 py-3 w-8"><input type="checkbox" aria-label="Select all shown" checked={allShownSelected} onChange={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((r) => r.key)))} /></th>
              <th className="px-2 py-3 sticky left-0 bg-dark-800/95 z-10">Product</th>
              <th className="px-2 py-3 text-right">Cost / kit of {KIT_SIZE}</th>
              <th className="px-2 py-3 text-right">Cost / vial</th>
              <th className="px-2 py-3 text-right">Market</th>
              <th className="px-2 py-3 text-right">Store price <span className="normal-case tracking-normal text-white/30">(live)</span></th>
              <th className="px-2 py-3 text-right">Member</th>
              <th className="px-2 py-3 text-right">Wholesale</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {shown.map((r) => {
              const err = edits[r.key] ? problems(r) : null
              return (
                <tr key={r.key} className={`transition-colors duration-300 hover:bg-white/[0.03] ${refused[r.key] ? 'bg-amber-500/[0.08]' : edits[r.key] ? 'bg-brand-500/[0.06] shadow-[inset_3px_0_0_rgba(129,140,248,0.8)]' : ''}`} data-testid={`row-${r.slug}-${(r.size ?? '').replace(/\s/g, '')}`}>
                  <td className="px-2 py-3 align-top"><input type="checkbox" aria-label={`Select ${rowLabel(r)}`} checked={selected.has(r.key)} onChange={() => toggle(r.key)} /></td>
                  <td className="px-2 py-3 align-top sticky left-0 bg-dark-800/95 z-10 min-w-[10rem] max-w-[13rem]">
                    <Link href={`/admin/products/${r.productId}/edit`} className="font-medium hover:text-brand-300">{r.productName}</Link>
                    <div className="text-xs text-white/45">{[r.size, r.sku, r.category, r.supplierRef && `supplier ${r.supplierRef}`, r.status !== 'ACTIVE' && r.status.toLowerCase()].filter(Boolean).join(' · ')}</div>
                    {err && <div className="text-xs text-red-400 mt-1">{err}</div>}
                    {refused[r.key] && <RefusedNote text={refused[r.key]} onReload={() => acceptCurrent([r.key])} />}
                  </td>
                  <td className="px-2 py-3 align-top text-right">
                    <MoneyInput value={kitValue(r)} onChange={(v) => setKit(r.key, v)} label={`Cost per kit for ${rowLabel(r)}`} />
                  </td>
                  <td className="px-2 py-3 align-top text-right">
                    <MoneyInput value={value(r, 'supplierCost')} onChange={(v) => setVial(r.key, v)} label={`Cost per vial for ${rowLabel(r)}`} />
                  </td>
                  <td className="px-2 py-3 align-top text-right">
                    <MoneyInput value={value(r, 'marketMedian')} onChange={(v) => setCell(r.key, 'marketMedian', v)} label={`Market median for ${rowLabel(r)}`} />
                    <MarketNote r={r} cents={cents} />
                  </td>
                  {PRICE_FIELDS.map((f) => (
                    <td key={f} className="px-2 py-3 align-top text-right">
                      <PriceCell r={r} field={f} {...cellProps} />
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
        {shown.length === 0 && <p className="p-6 text-sm text-white/40">No products match.</p>}
      </div>

      {/* Sheet — cards on phones */}
      <div className="md:hidden space-y-3" data-testid="pricing-cards">
        <label className="flex items-center gap-2 text-sm text-white/60 px-1">
          <input type="checkbox" checked={allShownSelected} onChange={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((r) => r.key)))} />
          Select all {shown.length} shown
        </label>
        {shown.map((r) => {
          const err = edits[r.key] ? problems(r) : null
          return (
            <div key={r.key} className={`glass rounded-2xl p-4 space-y-3 ${edits[r.key] ? 'ring-1 ring-brand-400/40' : ''}`}>
              <div className="flex items-start gap-3">
                <input type="checkbox" className="mt-1" aria-label={`Select ${rowLabel(r)}`} checked={selected.has(r.key)} onChange={() => toggle(r.key)} />
                <div className="min-w-0">
                  <Link href={`/admin/products/${r.productId}/edit`} className="font-semibold hover:text-brand-300">{r.productName}</Link>
                  <div className="text-xs text-white/45">{[r.size, r.sku, r.category, r.status !== 'ACTIVE' && r.status.toLowerCase()].filter(Boolean).join(' · ')}</div>
                  {err && <div className="text-xs text-red-400 mt-1">{err}</div>}
                  {refused[r.key] && <RefusedNote text={refused[r.key]} onReload={() => acceptCurrent([r.key])} />}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Labelled label={`Kit of ${KIT_SIZE}`}><MoneyInput wide value={kitValue(r)} onChange={(v) => setKit(r.key, v)} label={`Cost per kit for ${rowLabel(r)}`} /></Labelled>
                <Labelled label="Per vial"><MoneyInput wide value={value(r, 'supplierCost')} onChange={(v) => setVial(r.key, v)} label={`Cost per vial for ${rowLabel(r)}`} /></Labelled>
                <Labelled label="Market"><MoneyInput wide value={value(r, 'marketMedian')} onChange={(v) => setCell(r.key, 'marketMedian', v)} label={`Market median for ${rowLabel(r)}`} /></Labelled>
              </div>
              <div className="space-y-3 border-t border-white/5 pt-3">
                {PRICE_FIELDS.map((f) => (
                  <div key={f} className="flex items-start justify-between gap-3">
                    <span className="text-xs uppercase tracking-wider text-white/50 pt-2">{fieldName[f]}</span>
                    <PriceCell r={r} field={f} {...cellProps} />
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      {savePreview && (
        <div className="fixed inset-0 z-40 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-6" role="dialog" aria-modal="true" aria-label="Review price changes">
          <div className="w-full sm:max-w-2xl max-h-[85vh] overflow-auto bg-dark-800 border border-white/10 rounded-t-2xl sm:rounded-2xl">
            <ChangeList
              title={`Review ${savePreview.changes.length} change${savePreview.changes.length === 1 ? '' : 's'} before they go live`}
              testId="save-preview"
              changes={savePreview.changes}
              note={[
                savePreview.refused.length ? `${savePreview.refused.length} row${savePreview.refused.length === 1 ? '' : 's'} changed since you opened the sheet and will NOT be saved: ${savePreview.refused.map((x) => x.label).join(', ')} — reload ${savePreview.refused.length === 1 ? 'it' : 'them'} first.` : '',
                savePreview.changes.some(changeIsLoss) ? 'Prices in red are below cost.' : '',
              ].filter(Boolean).join(' ') || null}
              label={label} show={show} isLoss={changeIsLoss}
              onCancel={() => setSavePreview(null)} onApply={applySave} applying={saving}
            />
          </div>
        </div>
      )}

      {/* Save bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-dark-900/95 backdrop-blur p-3 lg:pl-72">
        <div className="flex items-center justify-between gap-3 max-w-6xl mx-auto">
          <span className="flex flex-wrap items-center gap-3 min-w-0">
            {dirty ? <UnsavedBadge label={`${cellCount} unsaved change${cellCount === 1 ? '' : 's'} on ${dirty} row${dirty === 1 ? '' : 's'}`} /> : <span className="text-sm text-white/50">No unsaved changes</span>}
            <SaveStatus state={saveState} />
          </span>
          <div className="flex gap-2 shrink-0">
            {dirty > 0 && <button type="button" onClick={() => { if (window.confirm('Discard all unsaved price changes?')) { setEdits({}); setBase({}); setKitDraft({}); setRefused({}) } }} className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/10 text-sm">Discard</button>}
            <button type="button" onClick={reviewSave} disabled={!dirty || saving} data-testid="pricing-save" className={`min-h-[44px] px-5 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all ${dirty && !saving ? 'shadow-[0_0_22px_-4px_rgba(99,102,241,0.85)]' : ''}`}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {saving ? 'Working…' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function RefusedNote({ text, onReload }: { text: string; onReload: () => void }) {
  return (
    <div className="mt-1 text-xs text-amber-300 flex flex-wrap items-center gap-x-2" role="alert" data-testid="row-refused">
      <span>Not saved — {text}</span>
      <button type="button" onClick={onReload} className="inline-flex items-center gap-1 underline hover:text-amber-200"><RotateCcw className="w-3 h-3" /> Reload current values</button>
    </div>
  )
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[10px] uppercase tracking-wider text-white/45 mb-1">{label}</span>
      {children}
    </label>
  )
}

function MoneyInput({ value, onChange, label, wide, danger }: { value: string; onChange: (v: string) => void; label: string; wide?: boolean; danger?: boolean }) {
  return (
    <span className={`relative inline-block ${wide ? 'w-full' : ''}`}>
      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-white/35 text-xs" aria-hidden="true">$</span>
      <input
        className={`${wide ? 'w-full' : 'w-[5.75rem]'} pl-5 pr-2 py-1.5 rounded-md bg-white/[0.04] border text-base sm:text-sm text-right tabular-nums focus:outline-none focus:border-brand-400 ${danger ? 'border-red-500/70 text-red-300' : 'border-white/10'}`}
        inputMode="decimal" value={value} placeholder="—" aria-label={label}
        onChange={(e) => onChange(e.target.value)}
      />
    </span>
  )
}

function MarketNote({ r, cents }: { r: PricingRow; cents: (r: PricingRow, f: Field) => number | null }) {
  const price = okCents(cents(r, 'price'))
  const market = okCents(cents(r, 'marketMedian'))
  if (price == null || !market) return null
  const d = Math.round(((price - market) / market) * 100)
  return <div className="text-[11px] mt-1 text-white/40">store is {d > 0 ? '+' : ''}{d}% vs market</div>
}

/**
 * One price with its markup controls: the $ input, then ▼ [markup % ▾] ▲.
 * ▲/▼ step the markup 1% (5% with shift) and recompute the price from cost
 * with the chosen ending; the dropdown jumps to a preset; typing a price
 * recomputes the %. Below the price: margin, profit, and (member/wholesale)
 * the % off the store price. Red when below cost.
 */
function PriceCell({
  r,
  field,
  cents,
  value,
  setCell,
  rounding,
}: {
  r: PricingRow
  field: PriceField
  cents: (r: PricingRow, f: Field) => number | null
  value: (r: PricingRow, f: Field) => string
  setCell: (key: string, f: Field, v: string) => void
  rounding: Rounding
}) {
  const cost = okCents(cents(r, 'supplierCost'))
  const price = okCents(cents(r, field))
  const retail = okCents(cents(r, 'price'))
  const mk = markupOf(price, cost)
  const loss = belowCost(price, cost)
  const setPrice = (c: number) => setCell(r.key, field, toDollars(c))

  // ▲ always raises the price and ▼ always lowers it, whatever the ending
  // (lib/admin/markup stepPrice: moves to the next ending when the markup
  // step would round back to — or past — the current price).
  const step = (dir: 1 | -1, big: boolean) => {
    if (!cost) return
    const next = stepPrice(price, cost, dir, big, rounding)
    if (next != null && next > 0) setPrice(next)
  }
  const presetValue = mk != null && (MARKUP_PRESETS as readonly number[]).includes(mk) ? String(mk) : ''
  const fixed = 'p-1.5 rounded-md bg-white/[0.05] hover:bg-white/15 disabled:opacity-30 disabled:hover:bg-white/[0.05]'

  return (
    <div className="inline-flex flex-col items-end gap-1 min-w-[9rem]">
      <MoneyInput value={value(r, field)} onChange={(v) => setCell(r.key, field, v)} danger={loss} label={`${fieldName[field]} price for ${rowLabel(r)}`} />
      <div className="inline-flex items-center gap-1" data-testid={`markup-${field}`}>
        <button type="button" className={fixed} disabled={!cost} aria-label={`Lower ${fieldName[field].toLowerCase()} markup (shift: 5%)`} title="−1% (shift −5%)"
          onClick={(e) => step(-1, e.shiftKey)}>
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
        <span className="relative">
          <select
            className={`appearance-none pl-2 pr-5 py-1 rounded-md bg-white/[0.04] border border-white/10 text-xs tabular-nums ${loss ? 'text-red-300' : 'text-white/80'} disabled:opacity-40`}
            disabled={!cost}
            value={presetValue}
            aria-label={`${fieldName[field]} markup for ${rowLabel(r)}`}
            onChange={(e) => e.target.value && cost && setPrice(priceFromMarkup(cost, Number(e.target.value), rounding))}
          >
            <option value="">{cost ? (mk == null ? 'markup' : `${pct(mk)} markup`) : 'no cost'}</option>
            {MARKUP_PRESETS.map((m) => <option key={m} value={m}>{m}% markup</option>)}
          </select>
          <ChevronDown className="w-3 h-3 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none text-white/40" aria-hidden="true" />
        </span>
        <button type="button" className={fixed} disabled={!cost} aria-label={`Raise ${fieldName[field].toLowerCase()} markup (shift: 5%)`} title="+1% (shift +5%)"
          onClick={(e) => step(1, e.shiftKey)}>
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
      </div>
      <Stats price={price} cost={cost} retail={field === 'price' ? null : retail} loss={loss} />
    </div>
  )
}

function Stats({ price, cost, retail, loss }: { price: number | null; cost: number | null; retail: number | null; loss: boolean }) {
  const off = retail != null ? pctOff(price, retail) : null
  const margin = marginOf(price, cost)
  const profit = profitOf(price, cost)
  if (price == null) return <span className="text-[11px] text-white/30">{retail != null ? 'not set' : ''}</span>
  return (
    <span className={`text-[11px] leading-tight text-right ${loss ? 'text-red-400 font-medium' : 'text-white/50'}`}>
      {loss && <AlertTriangle className="inline w-3 h-3 mr-0.5 -mt-0.5" aria-label="Below cost" />}
      {margin != null && <>{pct(margin)} margin · {money(profit)}</>}
      {off != null && off > 0 && <>{margin != null ? ' · ' : ''}{pct(off)} off store</>}
      {loss && <span className="block">below cost</span>}
    </span>
  )
}

function ChangeList({
  title,
  testId,
  changes,
  note,
  label,
  show,
  isLoss,
  onCancel,
  onApply,
  applying,
}: {
  title: string
  testId: string
  changes: Change[]
  note: string | null
  label: (key: string) => string
  show: (v: unknown) => string
  isLoss: (c: Change) => boolean
  onCancel: () => void
  onApply: () => void
  applying: boolean
}) {
  return (
    <div className="glass rounded-2xl p-4 space-y-3 border border-brand-400/30" data-testid={testId}>
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">{title}</p>
        <button type="button" onClick={onCancel} aria-label="Cancel" className="p-2 text-white/50 hover:text-white"><X className="w-4 h-4" /></button>
      </div>
      {note && <p className="text-sm text-amber-300">{note}</p>}
      <ul className="max-h-[50vh] overflow-auto text-sm divide-y divide-white/5">
        {changes.map((c, i) => (
          <li key={i} className={`py-1.5 flex flex-wrap gap-x-2 ${isLoss(c) ? 'text-red-300' : ''}`}>
            <span className="text-white/80">{label(c.key)}</span>
            <span className="text-white/50">{fieldName[c.field] ?? c.field}</span>
            <span className="text-white/40 line-through">{show(c.from)}</span>
            <span className={isLoss(c) ? 'text-red-300 font-semibold' : 'text-white'}>{show(c.to)}</span>
            {isLoss(c) && <span className="text-red-400 text-xs inline-flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> below cost</span>}
          </li>
        ))}
        {changes.length === 0 && <li className="py-2 text-white/50">Nothing would change.</li>}
      </ul>
      <div className="flex gap-2">
        <button type="button" onClick={onApply} disabled={!changes.length || applying} className="min-h-[44px] px-4 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white text-sm font-semibold">
          {applying ? 'Saving…' : `Apply ${changes.length} change${changes.length === 1 ? '' : 's'}`}
        </button>
        <button type="button" onClick={onCancel} className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] text-sm">Back</button>
      </div>
    </div>
  )
}
