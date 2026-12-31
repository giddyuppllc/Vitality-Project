'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArrowLeft, Save, Loader2 } from 'lucide-react'
import { ProductVariantsEditor, SIZES_AUTH_LOST } from '@/components/admin/product-variants-editor'
import { RestoreDraftBar, SaveStatus, UnsavedBadge, adminRequest, requestReauth, useDraft, useLeaveWarning, type SaveState } from '@/components/admin/save-guard'
import { ProductImagesEditor } from '@/components/admin/product-images-editor'
import { parseMoneyToCents } from '@/lib/money'
import { PriceHistory } from '@/components/admin/price-history'
import { StockPanel } from '@/components/admin/stock-panel'
import { CategorySelect } from '@/components/admin/category-select'

type Status = 'DRAFT' | 'ACTIVE' | 'ARCHIVED'

interface Form {
  name: string
  shortDesc: string
  description: string
  comparePrice: string
  sku: string
  inventory: string
  /** '' = the store-wide low-stock level. */
  lowStockThreshold: string
  status: Status
  featured: boolean
  tags: string
  categoryId: string
  /** Search & link previews; '' = the product name / short description. */
  seoTitle: string
  seoDesc: string
}

const empty: Form = {
  name: '', shortDesc: '', description: '',
  comparePrice: '',
  sku: '', inventory: '0', lowStockThreshold: '',
  status: 'ACTIVE', featured: false, tags: '', categoryId: '',
  seoTitle: '', seoDesc: '',
}

/** The server row → the form's text fields. */
type ProductRow = {
  name: string | null; shortDesc: string | null; description: string | null; price: number; comparePrice: number | null
  sku: string | null; inventory: number | null; lowStockThreshold?: number | null; status: Status; featured: boolean | null; tags: string[] | null; categoryId: string | null
  seoTitle?: string | null; seoDesc?: string | null
}
const formOf = (p: ProductRow): Form => ({
  name: p.name ?? '',
  shortDesc: p.shortDesc ?? '',
  description: p.description ?? '',
  comparePrice: p.comparePrice != null ? (p.comparePrice / 100).toFixed(2) : '',
  sku: p.sku ?? '',
  inventory: String(p.inventory ?? 0),
  lowStockThreshold: p.lowStockThreshold != null ? String(p.lowStockThreshold) : '',
  status: p.status ?? 'ACTIVE',
  featured: p.featured ?? false,
  tags: (p.tags ?? []).join(', '),
  categoryId: p.categoryId ?? '',
  seoTitle: p.seoTitle ?? '',
  seoDesc: p.seoDesc ?? '',
})

/** Form text → the API's value for each field. */
function valuesOf(f: Form, sized: boolean): Record<string, unknown> | string {
  const inventory = f.inventory.trim() === '' ? 0 : Number(f.inventory)
  if (!sized && (!Number.isInteger(inventory) || inventory < 0)) return 'Stock Count must be a whole number, 0 or more'
  const lowRaw = f.lowStockThreshold.trim()
  const lowStockThreshold = lowRaw === '' ? null : Number(lowRaw)
  if (lowStockThreshold !== null && (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0 || lowStockThreshold > 1000)) {
    return 'Low-stock alert level must be a whole number from 0 to 1000, or blank for the store default'
  }
  const compare = f.comparePrice.trim() ? parseMoneyToCents(f.comparePrice) : null
  if (f.comparePrice.trim() && compare === null) return 'Compare At must be an amount, e.g. 69.99'
  return {
    name: f.name,
    description: f.description,
    shortDesc: f.shortDesc,
    comparePrice: compare,
    sku: f.sku.trim() || null,
    categoryId: f.categoryId || null,
    ...(sized ? {} : { inventory }),
    lowStockThreshold,
    featured: f.featured,
    status: f.status,
    tags: f.tags ? f.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
    seoTitle: f.seoTitle.trim() || null,
    seoDesc: f.seoDesc.trim() || null,
  }
}

export default function EditProductPage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  // Stock is derived from the variants when a product has any — the editor
  // below reports its count so this form can show the total read-only instead
  // of offering a second, competing number to type into.
  const [variantCount, setVariantCount] = useState<number | null>(null)
  const [form, setForm] = useState<Form>(empty)
  /** What the server held when the form was (re)loaded: the stale-form baseline. */
  const [loaded, setLoaded] = useState<ProductRow | null>(null)
  /** The values the form's edits started from (= loaded, or a restored draft's): diff + stale-form baseline. */
  const [formBase, setFormBase] = useState<ProductRow | null>(null)
  const [sizesDirty, setSizesDirty] = useState(0)
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [success, setSuccess] = useState('')
  const [historyKey, setHistoryKey] = useState(0)
  const [stockKey, setStockKey] = useState(0)
  const saveSizes = useRef<null | (() => Promise<string | null>)>(null)
  const registerSaveAll = useCallback((fn: () => Promise<string | null>) => { saveSizes.current = fn }, [])

  const reload = useCallback(async (replaceForm: boolean) => {
    const r = await adminRequest<ProductRow>(`/api/admin/products/${id}`)
    if (r.authLost) requestReauth(() => reload(replaceForm))
    if (!r.ok) throw new Error(r.data.error ?? `Could not load this product (${r.status})`)
    const p = r.data
    setLoaded(p)
    if (replaceForm) {
      setForm(formOf(p))
      setFormBase(p)
    }
    return p as ProductRow
  }, [id])

  useEffect(() => {
    reload(true)
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load this product'))
      .finally(() => setLoading(false))
  }, [reload])

  // The "from" price follows the sizes; refresh it (and the history) after a size save.
  const onSizesSaved = useCallback(() => {
    reload(false).catch(() => {})
    setHistoryKey((k) => k + 1)
  }, [reload])

  // Adjust stock changed a level: refresh the sizes' stock and the product
  // total without touching any other unsaved edits on the page.
  const onStockAdjusted = useCallback(() => {
    setStockKey((k) => k + 1)
    reload(false)
      .then((p) => {
        setForm((f) => ({ ...f, inventory: String(p.inventory ?? 0) }))
        setFormBase((b) => (b ? { ...b, inventory: p.inventory } : b))
      })
      .catch(() => {})
  }, [reload])

  const set = (field: keyof Form) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => setForm((f) => ({ ...f, [field]: e.target.value }))

  const sized = (variantCount ?? 0) > 0
  const formDirty = !!formBase && JSON.stringify(form) !== JSON.stringify(formOf(formBase))
  const dirty = formDirty || sizesDirty > 0
  useLeaveWarning(dirty, 'This product has unsaved changes. Leave without saving?')
  // Typed edits are kept on this device until saved (reload / crash / expired sign-in).
  const draft = useDraft<{ form: Form; base: ProductRow | null }>(
    `product:${id}`,
    { form, base: formBase },
    (d) => !d.base || JSON.stringify(d.form) === JSON.stringify(formOf(d.base)),
    !loading,
  )
  const restoreDraft = () => {
    const d = draft.restore()
    if (!d?.base) return
    setForm(d.form)
    setFormBase(d.base)
  }
  useEffect(() => {
    if (saveState.kind !== 'saved') return
    const t = setTimeout(() => setSaveState({ kind: 'idle' }), 6000)
    return () => clearTimeout(t)
  }, [saveState])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void save()
  }

  const fail = (text: string) => {
    setError(text)
    setSaveState({ kind: 'error', text })
  }

  const save = async (): Promise<void> => {
    if (!formBase) return
    setSaving(true)
    setError('')
    setStale(false)
    setSuccess('')
    setSaveState({ kind: 'saving' })
    try {
      // 1. Sizes first (their prices are what checkout charges).
      const sizeError = saveSizes.current ? await saveSizes.current() : null
      if (sizeError === SIZES_AUTH_LOST) {
        fail('Not saved — your sign-in expired. Your edits are kept; sign in again, then retry.')
        requestReauth(save)
        return
      }
      if (sizeError) return fail(sizeError)
      // 2. Only the product fields that changed, with the values the form
      //    showed for them — a form opened before someone else's save is
      //    refused instead of writing the stale values back.
      const next = valuesOf(form, sized)
      if (typeof next === 'string') return fail(next)
      const base = valuesOf(formOf(formBase), sized) as Record<string, unknown>
      const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(base[k]))
      if (changed.length === 0) {
        setSuccess(sizesDirty || saveSizes.current ? 'Saved.' : 'Nothing to save.')
        setSaveState({ kind: 'saved' })
        setHistoryKey((k) => k + 1)
        return
      }
      const raw = formBase as unknown as Record<string, unknown>
      const body = {
        ...Object.fromEntries(changed.map((k) => [k, next[k]])),
        expected: Object.fromEntries(changed.map((k) => [k, k === 'shortDesc' && raw[k] == null ? null : raw[k]])),
      }
      // shortDesc: an empty box means "none".
      if ('shortDesc' in body && body.shortDesc === '') (body as Record<string, unknown>).shortDesc = undefined
      const r = await adminRequest<ProductRow>(`/api/admin/products/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
      if (r.authLost) {
        fail('Not saved — your sign-in expired. Your edits are kept; sign in again, then retry.')
        requestReauth(save)
        return
      }
      if (!r.ok) {
        if (r.status === 409) setStale(true)
        return fail(r.data.error ?? `Save failed (${r.status}) — your edits are still here.`)
      }
      // Show exactly what the server stored (the save returns the row).
      setLoaded((cur) => ({ ...(cur ?? r.data), ...r.data }))
      setFormBase(r.data)
      setForm(formOf(r.data))
      setHistoryKey((k) => k + 1)
      setSuccess('Product saved — live on the store now.')
      setSaveState({ kind: 'saved' })
    } catch {
      fail('Save failed — check your connection and try again. Your edits are still here.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
      </div>
    )
  }

  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-4 mb-8">
        <button onClick={() => router.push('/admin/products')} className="text-white/40 hover:text-white transition-colors">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-2xl font-bold">Edit Product</h1>
          <p className="text-white/40 text-sm mt-0.5">{form.name}</p>
        </div>
        {dirty && <span className="ml-auto"><UnsavedBadge /></span>}
      </div>
      {draft.pending && (
        <div className="mb-5">
          <RestoreDraftBar savedAt={draft.pending.savedAt} what="product edits" onRestore={restoreDraft} onDiscard={draft.discard} />
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Basic Info */}
        <div className="glass rounded-2xl p-6 space-y-4">
          <h2 className="font-semibold text-white/80">Basic Info</h2>
          <Input label="Product Name *" required value={form.name} onChange={set('name')} />
          <Input label="Short Description" value={form.shortDesc} onChange={set('shortDesc')} placeholder="One-liner for product cards" />
          <div>
            <label className="text-sm font-medium text-white/70 mb-1.5 block">Full Description *</label>
            <textarea
              required rows={6} value={form.description} onChange={set('description')}
              className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
            />
          </div>
        </div>

        {/* Images */}
        <div className="glass rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="font-semibold text-white/80">Product Images</h2>
            <p className="text-xs text-white/40 mt-1">
              The <strong className="text-white/60">Card</strong> image (first one) is what shows on the shop &amp; homepage cards.
              Add a photo, then hover any image to make it the card image or remove it. Pick a size under a photo to show it only when that size is selected (cards show the cheapest size’s photo). Changes go live right away.
            </p>
          </div>
          <ProductImagesEditor productId={id as string} />
        </div>

        {/* Pricing — the sizes hold the prices; this is read-only */}
        <div className="glass rounded-2xl p-6 space-y-4">
          <h2 className="font-semibold text-white/80">Pricing</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="text-sm font-medium text-white/70 mb-1.5 block">Selling price</span>
              <div className="px-4 py-2.5 rounded-xl bg-dark-800 border border-white/10 text-white/80 tabular-nums" data-testid="from-price">
                {sized && loaded ? <>From ${(loaded.price / 100).toFixed(2)} <span className="text-white/40 text-sm">(cheapest size)</span></> : <span className="text-amber-300 text-sm">Add a size below to set a price</span>}
              </div>
              <p className="mt-1.5 text-xs text-white/40">Set prices on the sizes below — that is what checkout charges. Member, wholesale and cost: <a href="/admin/pricing" className="underline">Pricing &amp; margins</a>.</p>
            </div>
            <Input label="Compare At ($)" inputMode="decimal" value={form.comparePrice} onChange={set('comparePrice')} placeholder="69.99" hint="Shows a strikethrough “was” price. Display only." />
          </div>
        </div>

        {/* Inventory */}
        <div className="glass rounded-2xl p-6 space-y-4">
          <h2 className="font-semibold text-white/80">Inventory</h2>
          <div className="grid grid-cols-2 gap-4">
            <Input label="SKU" value={form.sku} onChange={set('sku')} placeholder="VP-BPC-5MG" />
            {sized ? (
              <div>
                <label className="block text-sm text-white/60 mb-1.5">Stock Count</label>
                <div className="w-full px-3 py-2 rounded-lg bg-dark-800 border border-white/10 text-white/50 tabular-nums">
                  {form.inventory}
                </div>
                <p className="mt-1.5 text-xs text-white/40">
                  Total of the {variantCount} variant{variantCount === 1 ? '' : 's'} below. Stock is
                  held per variant because that is what checkout draws down — edit it on the
                  variant lines.
                </p>
              </div>
            ) : (
              <Input label="Stock Count" type="number" min="0" value={form.inventory} onChange={set('inventory')} />
            )}
            <Input
              label="Low-stock alert level"
              type="number"
              min="0"
              max="1000"
              value={form.lowStockThreshold}
              onChange={set('lowStockThreshold')}
              placeholder="Store default"
              hint="Alert when a size falls to this many units or fewer. Blank = the store-wide level (Settings → Storefront)."
            />
          </div>
        </div>

        {/* Publishing */}
        <div className="glass rounded-2xl p-6 space-y-4">
          <h2 className="font-semibold text-white/80">Publishing</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-white/70 mb-1.5 block">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as Status }))}
                className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="ACTIVE">Active</option>
                <option value="DRAFT">Draft</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.featured}
                  onChange={(e) => setForm((f) => ({ ...f, featured: e.target.checked }))}
                  className="w-4 h-4 rounded accent-brand-500"
                />
                <span className="text-sm font-medium text-white/70">Featured on homepage</span>
              </label>
            </div>
          </div>
          <div>
            <label className="text-sm font-medium text-white/70 mb-1.5 block">Category</label>
            <CategorySelect
              value={form.categoryId}
              onChange={(categoryId) => setForm((f) => ({ ...f, categoryId }))}
              className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <Input label="Tags (comma separated)" value={form.tags} onChange={set('tags')} placeholder="peptide, recovery, bpc-157" />
        </div>

        {/* Search & link previews */}
        <div className="glass rounded-2xl p-6 space-y-4">
          <h2 className="font-semibold text-white/80">Search &amp; link previews</h2>
          <Input label="Page title" value={form.seoTitle} onChange={set('seoTitle')} maxLength={70} hint="Shown in Google results and shared links. Blank = the product name." data-testid="product-seo-title" />
          <Input label="Description" value={form.seoDesc} onChange={set('seoDesc')} maxLength={170} hint="One or two sentences for search results. Blank = the short description." data-testid="product-seo-desc" />
        </div>

        {/* Variants */}
        <div className="glass rounded-2xl p-6 space-y-4">
          <h2 className="font-semibold text-white/80">Sizes &amp; prices</h2>
          <p className="text-xs text-white/40">
            Each size (dose or pack) has its own price and stock — that is exactly what the store shows and checkout charges.
            Save changes saves every edited size too.
          </p>
          <ProductVariantsEditor productId={id as string} onCountChange={setVariantCount} onSaved={onSizesSaved} registerSaveAll={registerSaveAll} onDirtyChange={setSizesDirty} stockRefreshKey={stockKey} />
        </div>

        <StockPanel productId={id as string} refreshKey={historyKey} onAdjusted={onStockAdjusted} />

        <PriceHistory productId={id as string} refreshKey={historyKey} onReverted={() => { onSizesSaved(); window.location.reload() }} />

        {/* Feedback */}
        {error && (
          <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300 flex flex-wrap items-center gap-3">
            <span className="flex-1">{error}</span>
            {stale && <button type="button" onClick={() => { setStale(false); setError(''); setSaveState({ kind: 'idle' }); reload(true) }} className="underline">Reload current values (drops your edits to this form)</button>}
          </div>
        )}
        {success && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-emerald-300 text-sm">✓ {success}</p>}

        <div className="flex flex-wrap items-center gap-3 sticky bottom-0 py-3 bg-[#0f0f12]/90 backdrop-blur z-10">
          <Button type="submit" disabled={saving} size="lg" data-testid="product-save" className={dirty && !saving ? 'shadow-[0_0_22px_-4px_rgba(99,102,241,0.85)]' : ''}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
            {saving ? 'Saving…' : 'Save Changes'}
          </Button>
          <Button type="button" variant="secondary" size="lg" onClick={() => router.push('/admin/products')}>
            Cancel
          </Button>
          {dirty && saveState.kind === 'idle' && <UnsavedBadge />}
          <SaveStatus state={saveState} />
        </div>
      </form>
    </div>
  )
}
