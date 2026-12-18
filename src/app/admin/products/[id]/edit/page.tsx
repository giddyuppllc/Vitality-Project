'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArrowLeft, Save, Loader2 } from 'lucide-react'
import { ProductVariantsEditor } from '@/components/admin/product-variants-editor'
import { ProductImagesEditor } from '@/components/admin/product-images-editor'
import { parseMoneyToCents } from '@/lib/money'
import { PriceHistory } from '@/components/admin/price-history'

type Status = 'DRAFT' | 'ACTIVE' | 'ARCHIVED'

interface Form {
  name: string
  shortDesc: string
  description: string
  comparePrice: string
  sku: string
  inventory: string
  status: Status
  featured: boolean
  tags: string
  categoryId: string
}

const empty: Form = {
  name: '', shortDesc: '', description: '',
  comparePrice: '',
  sku: '', inventory: '0',
  status: 'ACTIVE', featured: false, tags: '', categoryId: '',
}

/** The server row → the form's text fields. */
type ProductRow = {
  name: string | null; shortDesc: string | null; description: string | null; price: number; comparePrice: number | null
  sku: string | null; inventory: number | null; status: Status; featured: boolean | null; tags: string[] | null; categoryId: string | null
}
const formOf = (p: ProductRow): Form => ({
  name: p.name ?? '',
  shortDesc: p.shortDesc ?? '',
  description: p.description ?? '',
  comparePrice: p.comparePrice != null ? (p.comparePrice / 100).toFixed(2) : '',
  sku: p.sku ?? '',
  inventory: String(p.inventory ?? 0),
  status: p.status ?? 'ACTIVE',
  featured: p.featured ?? false,
  tags: (p.tags ?? []).join(', '),
  categoryId: p.categoryId ?? '',
})

/** Form text → the API's value for each field. */
function valuesOf(f: Form, sized: boolean): Record<string, unknown> | string {
  const inventory = f.inventory.trim() === '' ? 0 : Number(f.inventory)
  if (!sized && (!Number.isInteger(inventory) || inventory < 0)) return 'Stock Count must be a whole number, 0 or more'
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
    featured: f.featured,
    status: f.status,
    tags: f.tags ? f.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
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
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [success, setSuccess] = useState('')
  const [historyKey, setHistoryKey] = useState(0)
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
  const saveSizes = useRef<null | (() => Promise<string | null>)>(null)
  const registerSaveAll = useCallback((fn: () => Promise<string | null>) => { saveSizes.current = fn }, [])

  useEffect(() => {
    fetch('/api/admin/categories')
      .then((r) => (r.ok ? r.json() : []))
      .then((c) => setCategories(Array.isArray(c) ? c : []))
      .catch(() => setCategories([]))
  }, [])

  const reload = useCallback(async (replaceForm: boolean) => {
    const r = await fetch(`/api/admin/products/${id}`, { cache: 'no-store' })
    const p = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(p?.error ?? `Could not load this product (${r.status})`)
    setLoaded(p)
    if (replaceForm) setForm(formOf(p))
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

  const set = (field: keyof Form) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => setForm((f) => ({ ...f, [field]: e.target.value }))

  const sized = (variantCount ?? 0) > 0

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!loaded) return
    setSaving(true)
    setError('')
    setStale(false)
    setSuccess('')
    try {
      // 1. Sizes first (their prices are what checkout charges).
      const sizeError = saveSizes.current ? await saveSizes.current() : null
      if (sizeError) {
        setError(sizeError)
        return
      }
      // 2. Only the product fields that changed, with the values the form
      //    showed for them — a form opened before someone else's save is
      //    refused instead of writing the stale values back.
      const next = valuesOf(form, sized)
      if (typeof next === 'string') {
        setError(next)
        return
      }
      const base = valuesOf(formOf(loaded), sized) as Record<string, unknown>
      const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(base[k]))
      if (changed.length === 0) {
        setSuccess(saveSizes.current ? 'Saved.' : 'Nothing to save.')
        setHistoryKey((k) => k + 1)
        return
      }
      const raw = loaded as unknown as Record<string, unknown>
      const body = {
        ...Object.fromEntries(changed.map((k) => [k, next[k]])),
        expected: Object.fromEntries(changed.map((k) => [k, k === 'shortDesc' && raw[k] == null ? null : raw[k]])),
      }
      // shortDesc: an empty box means "none".
      if ('shortDesc' in body && body.shortDesc === '') (body as Record<string, unknown>).shortDesc = undefined
      const res = await fetch(`/api/admin/products/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await res.json().catch(() => null)
      if (!res.ok) {
        if (res.status === 409) setStale(true)
        setError(res.status === 401 ? 'Not saved — your admin session expired. Reload and sign in again.' : typeof d?.error === 'string' ? d.error : `Save failed (${res.status})`)
        return
      }
      // Show exactly what the server stored.
      await reload(true)
      setHistoryKey((k) => k + 1)
      setSuccess('Product saved — live on the store now.')
    } catch {
      setError('Save failed — check your connection and try again')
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
      </div>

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
              Add a photo, then hover any image to make it the card image or remove it. Changes go live right away.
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
            <select
              value={form.categoryId}
              onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <Input label="Tags (comma separated)" value={form.tags} onChange={set('tags')} placeholder="peptide, recovery, bpc-157" />
        </div>

        {/* Variants */}
        <div className="glass rounded-2xl p-6 space-y-4">
          <h2 className="font-semibold text-white/80">Sizes &amp; prices</h2>
          <p className="text-xs text-white/40">
            Each size (dose or pack) has its own price and stock — that is exactly what the store shows and checkout charges.
            Save changes saves every edited size too.
          </p>
          <ProductVariantsEditor productId={id as string} onCountChange={setVariantCount} onSaved={onSizesSaved} registerSaveAll={registerSaveAll} />
        </div>

        <PriceHistory productId={id as string} refreshKey={historyKey} onReverted={() => { onSizesSaved(); window.location.reload() }} />

        {/* Feedback */}
        {error && (
          <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300 flex flex-wrap items-center gap-3">
            <span className="flex-1">{error}</span>
            {stale && <button type="button" onClick={() => { setStale(false); setError(''); reload(true) }} className="underline">Reload current values</button>}
          </div>
        )}
        {success && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-emerald-300 text-sm">✓ {success}</p>}

        <div className="flex gap-3">
          <Button type="submit" disabled={saving} size="lg">
            {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
            Save Changes
          </Button>
          <Button type="button" variant="secondary" size="lg" onClick={() => router.push('/admin/products')}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  )
}
