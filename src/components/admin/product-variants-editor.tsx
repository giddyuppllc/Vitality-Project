'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, Trash2, Save, Loader2, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { parseMoneyToCents } from '@/lib/money'
import { RestoreDraftBar, adminRequest, requestReauth, useDraft } from '@/components/admin/save-guard'

/** Returned by a save whose session expired: the page opens the sign-in dialog. */
export const SIZES_AUTH_LOST = '__auth_lost__'

interface Variant {
  id: string
  name: string
  sku: string | null
  price: number // cents
  inventory: number
  shipNote: string | null
}

interface Draft {
  id: string | null
  name: string
  sku: string
  price: string // dollars
  inventory: string
  shipNote: string
  /** What the server holds — the baseline for "changed" and the stale-form guard. */
  original: Variant | null
  saving: boolean
  saved: boolean
}

function toDraft(v: Variant): Draft {
  return {
    id: v.id,
    name: v.name,
    sku: v.sku ?? '',
    price: (v.price / 100).toFixed(2),
    inventory: String(v.inventory),
    shipNote: v.shipNote ?? '',
    original: v,
    saving: false,
    saved: false,
  }
}

/** The fields of a row that differ from what the server holds. */
function changes(d: Draft): Partial<Pick<Variant, 'name' | 'sku' | 'price' | 'inventory' | 'shipNote'>> | 'bad-price' | 'bad-stock' {
  const price = parseMoneyToCents(d.price)
  if (price === null || price <= 0) return 'bad-price'
  const inventory = d.inventory.trim() === '' ? 0 : Number(d.inventory)
  if (!Number.isInteger(inventory) || inventory < 0) return 'bad-stock'
  const next = { name: d.name.trim(), sku: d.sku.trim() || null, price, inventory, shipNote: d.shipNote.trim() || null }
  if (!d.original) return next
  const out: Record<string, unknown> = {}
  for (const k of ['name', 'sku', 'price', 'inventory', 'shipNote'] as const) if (next[k] !== (d.original[k] ?? null)) out[k] = next[k]
  return out
}
const isDirty = (d: Draft) => {
  const c = changes(d)
  return typeof c === 'string' || Object.keys(c).length > 0
}

/**
 * The sizes of a product and their prices — the ONLY prices checkout charges.
 *
 * Saves are partial (only the fields you changed) and carry the values the
 * row showed when loaded, so a row opened before someone else's save (another
 * tab, the pricing sheet, a checkout taking stock) is refused with a reload
 * prompt instead of writing the stale numbers back. Saving one row never
 * discards the unsaved edits in another. The page's main Save button saves
 * every changed row too (registerSaveAll).
 */
export function ProductVariantsEditor({
  productId,
  onCountChange,
  onSaved,
  registerSaveAll,
  onDirtyChange,
  stockRefreshKey,
}: {
  productId: string
  /** Bump after stock changes elsewhere (Adjust stock): re-reads each size's stock, keeping typed edits. */
  stockRefreshKey?: number
  /** Lets the parent form show a read-only derived stock total. */
  onCountChange?: (n: number) => void
  /** After any size write (the product's "from" price may have moved). */
  onSaved?: () => void
  /** Gives the page a function that saves every changed row; resolves to an error message or null. */
  registerSaveAll?: (fn: () => Promise<string | null>) => void
  /** How many sizes hold unsaved edits (the page's indicator + leave warning). */
  onDirtyChange?: (n: number) => void
}) {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ text: string; stale?: boolean } | null>(null)
  const draftsRef = useRef<Draft[]>([])
  draftsRef.current = drafts
  const dirtyRows = drafts.filter(isDirty)
  useEffect(() => {
    onDirtyChange?.(dirtyRows.length)
  }, [dirtyRows.length, onDirtyChange])
  // Unsaved size edits survive a reload / crash / expired sign-in (with the
  // values each row showed, so the stale-form check still applies).
  type Kept = Pick<Draft, 'id' | 'name' | 'sku' | 'price' | 'inventory' | 'shipNote' | 'original'>
  const kept: Kept[] = dirtyRows.map(({ id, name, sku, price, inventory, shipNote, original }) => ({ id, name, sku, price, inventory, shipNote, original }))
  const draft = useDraft<Kept[]>(`product:${productId}:sizes`, kept, (k) => k.length === 0, !loading)
  const restoreDraft = () => {
    const k = draft.restore()
    if (!k) return
    setDrafts((ds) => {
      const out = ds.map((d) => {
        const r = k.find((x) => x.id && x.id === d.id)
        return r ? { ...d, ...r, original: r.original ?? d.original, saving: false, saved: false } : d
      })
      for (const r of k) if (!r.id) out.push({ ...r, saving: false, saved: false })
      return out
    })
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await adminRequest<Variant[]>(`/api/admin/products/${productId}/variants`)
      if (r.authLost) {
        setError({ text: 'Your admin sign-in expired — sign in again to load the sizes.' })
        requestReauth(() => load())
        return
      }
      if (!r.ok || !Array.isArray(r.data)) {
        setError({ text: r.data.error ?? `Could not load sizes (${r.status}).` })
        return
      }
      const data: Variant[] = r.data
      setDrafts(data.map(toDraft))
      onCountChange?.(data.length)
    } finally {
      setLoading(false)
    }
  }, [productId, onCountChange])

  useEffect(() => {
    load()
  }, [load])

  // Stock moved outside this editor (Adjust stock): take the new levels as the
  // baseline; a row whose stock box was being edited keeps the typed value.
  useEffect(() => {
    if (!stockRefreshKey) return
    let live = true
    adminRequest<Variant[]>(`/api/admin/products/${productId}/variants`).then((r) => {
      if (!live || !r.ok || !Array.isArray(r.data)) return
      const fresh = new Map((r.data as Variant[]).map((v) => [v.id, v]))
      setDrafts((ds) =>
        ds.map((d) => {
          const v = d.id ? fresh.get(d.id) : undefined
          if (!v || !d.original) return d
          const untouched = d.inventory === String(d.original.inventory)
          return { ...d, inventory: untouched ? String(v.inventory) : d.inventory, original: { ...d.original, inventory: v.inventory } }
        }),
      )
    })
    return () => {
      live = false
    }
  }, [stockRefreshKey, productId])

  const explain = async (res: Response, what: string) => {
    let detail = ''
    try {
      const body = await res.json()
      detail = typeof body?.error === 'string' ? body.error : ''
    } catch {
      /* non-JSON body */
    }
    if (res.status === 401 || res.status === 403) return `Not saved — your admin session expired. Reload and sign in again.`
    return `${what} failed${detail ? ` — ${detail}` : ` (${res.status})`}`
  }

  const update = (idx: number, patch: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, i) => (i === idx ? { ...d, ...patch, saved: false } : d)))
  const setRow = (key: string | null, idx: number, fn: (d: Draft) => Draft) =>
    setDrafts((ds) => ds.map((d, i) => ((key ? d.id === key : i === idx) ? fn(d) : d)))

  /** Save one row. Returns an error message, or null on success / nothing to do. */
  const saveRow = async (idx: number): Promise<string | null> => {
    const d = draftsRef.current[idx]
    if (!d) return null
    const c = changes(d)
    const label = d.name || 'new size'
    if (!d.name.trim()) return 'Every size needs a name.'
    if (c === 'bad-price') return `${label}: "${d.price}" is not a valid price — enter a number above 0, like 64 or 64.00.`
    if (c === 'bad-stock') return `${label}: stock must be a whole number, 0 or more.`
    if (d.id && Object.keys(c).length === 0) return null
    setRow(d.id, idx, (r) => ({ ...r, saving: true }))
    try {
      const expected = d.original ? Object.fromEntries(Object.keys(c).map((k) => [k, d.original![k as keyof Variant]])) : undefined
      const res = await adminRequest<Variant>(d.id ? `/api/admin/products/${productId}/variants/${d.id}` : `/api/admin/products/${productId}/variants`, {
        method: d.id ? 'PATCH' : 'POST',
        body: JSON.stringify(d.id ? { ...c, expected } : c),
      })
      if (!res.ok) {
        setRow(d.id, idx, (r) => ({ ...r, saving: false }))
        if (res.authLost) return SIZES_AUTH_LOST
        const msg = `${d.id ? `Saving ${label}` : `Adding ${label}`} failed — ${res.data.error ?? `error ${res.status}`}`
        if (res.status === 409) setError({ text: msg, stale: true })
        return msg
      }
      // Show exactly what the server stored.
      const v: Variant = res.data
      setRow(d.id, idx, () => ({ ...toDraft(v), saved: true }))
      if (!d.id) onCountChange?.(draftsRef.current.length)
      onSaved?.()
      return null
    } catch {
      setRow(d.id, idx, (r) => ({ ...r, saving: false }))
      return `Saving ${label} failed — check your connection and try again.`
    }
  }

  const saveAll = useCallback(async (): Promise<string | null> => {
    const errors: string[] = []
    for (let i = 0; i < draftsRef.current.length; i++) {
      if (!isDirty(draftsRef.current[i])) continue
      const e = await saveRow(i)
      if (e) errors.push(e)
    }
    if (errors.includes(SIZES_AUTH_LOST)) return SIZES_AUTH_LOST
    return errors.length ? errors.join(' ') : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId])

  useEffect(() => {
    registerSaveAll?.(saveAll)
  }, [registerSaveAll, saveAll])

  const onSaveClick = async (idx: number) => {
    setError(null)
    const e = await saveRow(idx)
    if (e === SIZES_AUTH_LOST) {
      setError({ text: 'Not saved — your sign-in expired. Your edit is kept; sign in again to retry.' })
      requestReauth(() => onSaveClick(idx))
    } else if (e) setError((cur) => cur ?? { text: e })
  }

  const removeRow = async (idx: number) => {
    const d = drafts[idx]
    if (d.id) {
      if (!confirm(`Delete size "${d.name}"?`)) return
      const res = await fetch(`/api/admin/products/${productId}/variants/${d.id}`, { method: 'DELETE' })
      if (res.ok) {
        setDrafts((ds) => ds.filter((x) => x.id !== d.id))
        onCountChange?.(drafts.length - 1)
        onSaved?.()
      } else setError({ text: await explain(res, 'Delete') })
    } else {
      setDrafts((ds) => ds.filter((_, i) => i !== idx))
    }
  }

  const addRow = () => {
    if (drafts.some((d) => !d.id)) return
    setDrafts((ds) => [...ds, { id: null, name: '', sku: '', price: '', inventory: '0', shipNote: '', original: null, saving: false, saved: false }])
  }

  if (loading)
    return (
      <div className="flex items-center gap-2 text-white/50 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading sizes…
      </div>
    )

  return (
    <div className="space-y-3">
      {draft.pending && <RestoreDraftBar savedAt={draft.pending.savedAt} what="size edits" onRestore={restoreDraft} onDiscard={draft.discard} />}
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          <span className="flex-1">{error.text}</span>
          {error.stale && (
            <button type="button" onClick={() => { setError(null); load() }} className="underline text-red-200">
              Reload sizes
            </button>
          )}
          <button type="button" onClick={() => setError(null)} className="text-red-300/70 hover:text-red-200" aria-label="Dismiss">
            &times;
          </button>
        </div>
      )}
      {drafts.length === 0 ? (
        <p className="text-sm text-amber-300">This product has no size yet, so it can’t be sold. Add one with its price.</p>
      ) : (
        <div className="space-y-2">
          {drafts.map((d, i) => {
            const dirty = isDirty(d)
            return (
              <div
                key={d.id ?? `new-${i}`}
                className={`grid grid-cols-2 sm:grid-cols-12 gap-2 items-end p-3 rounded-xl border ${dirty ? 'bg-brand-500/[0.07] border-brand-400/30' : 'bg-dark-700/50 border-white/5'}`}
                data-testid={`size-row-${d.id ?? 'new'}`}
              >
                <div className="col-span-2 sm:col-span-4">
                  <Input label="Size" value={d.name} onChange={(e) => update(i, { name: e.target.value })} placeholder="10 mg" />
                </div>
                <div className="sm:col-span-2">
                  <Input label="SKU" value={d.sku} onChange={(e) => update(i, { sku: e.target.value })} placeholder="Optional" />
                </div>
                <div className="sm:col-span-2">
                  <Input label="Price ($)" inputMode="decimal" value={d.price} onChange={(e) => update(i, { price: e.target.value })} />
                </div>
                <div className="sm:col-span-2">
                  <Input label="Stock" inputMode="numeric" value={d.inventory} onChange={(e) => update(i, { inventory: e.target.value })} />
                </div>
                <div className="col-span-2 sm:col-span-12 order-last">
                  <Input label="Shipping note (optional)" value={d.shipNote} onChange={(e) => update(i, { shipNote: e.target.value })} placeholder="e.g. Ships in 3–4 weeks — shown to shoppers when this size is picked" />
                </div>
                <div className="sm:col-span-2 flex gap-1 justify-end items-center min-h-[42px]">
                  {d.saved && !dirty && <span className="text-emerald-300 inline-flex items-center" role="status" title="Saved"><Check className="w-4 h-4" /><span className="sr-only">Saved</span></span>}
                  <button
                    type="button"
                    onClick={() => onSaveClick(i)}
                    disabled={!dirty || d.saving}
                    className="p-2 text-brand-400 hover:text-brand-300 disabled:opacity-40 transition-colors"
                    title="Save this size"
                    aria-label={`Save ${d.name || 'new size'}`}
                  >
                    {d.saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  </button>
                  <button type="button" onClick={() => removeRow(i)} className="p-2 text-red-400 hover:text-red-300 transition-colors" title="Delete" aria-label={`Delete ${d.name || 'new size'}`}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Button type="button" variant="secondary" size="sm" onClick={addRow}>
        <Plus className="w-4 h-4" /> Add size
      </Button>
    </div>
  )
}
