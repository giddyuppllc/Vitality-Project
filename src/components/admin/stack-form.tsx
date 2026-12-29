'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Lock, Plus, Save, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ImageUpload } from '@/components/admin/image-upload'
import { adminFetch } from '@/lib/admin-fetch'
import { parseMoneyToCents } from '@/lib/money'
import { previewSetPrice } from '@/lib/stack-pricing'

export interface StackFormProduct {
  id: string
  name: string
  status: string
  category: string | null
  variants: Array<{ id: string; name: string; price: number }>
}

export interface StackFormValue {
  id?: string
  updatedAt?: string
  name: string
  slug: string
  shortDesc: string
  description: string
  imageUrl: string | null
  accentClass: string | null
  pricing: 'VOLUME' | 'PERCENT' | 'FIXED'
  discountPct: number | null
  setPriceCents: number | null
  active: boolean
  sortOrder: number
  seoTitle: string | null
  seoDescription: string | null
  components: Array<{ productId: string; variantId: string | null; lockSize: boolean; quantity: number; blurb: string | null }>
}

const money = (c: number) => `$${(c / 100).toFixed(2)}`
const slugify = (v: string) =>
  v
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)

const selectCls =
  'w-full px-3 py-2 rounded-xl bg-dark-700 border border-white/10 text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500'

export function StackForm({
  initial,
  products,
  accents,
}: {
  initial: StackFormValue
  products: StackFormProduct[]
  accents: ReadonlyArray<{ value: string; label: string }>
}) {
  const router = useRouter()
  const editing = !!initial.id
  const [f, setF] = useState<StackFormValue>(initial)
  const [slugTouched, setSlugTouched] = useState(editing)
  const [pct, setPct] = useState(initial.discountPct != null ? String(initial.discountPct) : '')
  const [setPrice, setSetPrice] = useState(initial.setPriceCents != null ? (initial.setPriceCents / 100).toFixed(2) : '')
  const [adding, setAdding] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const up = <K extends keyof StackFormValue>(k: K, v: StackFormValue[K]) => setF((s) => ({ ...s, [k]: v }))
  const upC = (i: number, patch: Partial<StackFormValue['components'][number]>) =>
    setF((s) => ({ ...s, components: s.components.map((c, j) => (j === i ? { ...c, ...patch } : c)) }))

  const setValue = f.components.reduce((sum, c) => {
    const p = byId.get(c.productId)
    const v = p?.variants.find((x) => x.id === c.variantId) ?? p?.variants.filter((x) => x.price > 0).sort((a, b) => a.price - b.price)[0]
    return sum + (v?.price ?? 0) * c.quantity
  }, 0)
  const preview = previewSetPrice(
    { pricing: f.pricing, discountPct: Number(pct) || null, setPriceCents: parseMoneyToCents(setPrice) ?? null },
    setValue,
  )

  const addComponent = () => {
    if (!adding || f.components.some((c) => c.productId === adding)) return
    const p = byId.get(adding)
    const cheapest = p?.variants.filter((v) => v.price > 0).sort((a, b) => a.price - b.price)[0]
    setF((s) => ({
      ...s,
      components: [...s.components, { productId: adding, variantId: cheapest?.id ?? null, lockSize: s.pricing === 'FIXED', quantity: 1, blurb: null }],
    }))
    setAdding('')
  }
  const move = (i: number, d: -1 | 1) =>
    setF((s) => {
      const cs = [...s.components]
      const j = i + d
      if (j < 0 || j >= cs.length) return s
      ;[cs[i], cs[j]] = [cs[j], cs[i]]
      return { ...s, components: cs }
    })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSaved('')
    setSaving(true)
    const body = {
      ...f,
      discountPct: f.pricing === 'PERCENT' ? Number(pct) || null : null,
      setPriceCents: f.pricing === 'FIXED' ? parseMoneyToCents(setPrice) ?? null : null,
      expectedUpdatedAt: f.updatedAt ?? null,
    }
    const res = await adminFetch<{ stack: { id: string; updatedAt: string } }>(editing ? `/api/admin/stacks/${f.id}` : '/api/admin/stacks', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    setSaving(false)
    if (!res.ok) return setError(res.error)
    if (!editing) {
      router.push(`/admin/stacks/${res.data.stack.id}?created=1`)
      return
    }
    setF((s) => ({ ...s, updatedAt: res.data.stack.updatedAt }))
    setSaved('Saved. The store shows the change now.')
    router.refresh()
  }

  const remove = async () => {
    if (!f.id || !confirm(`Delete "${f.name}"? Its page at /stacks/${f.slug} stops working. Orders already placed are not affected.`)) return
    setSaving(true)
    const res = await adminFetch(`/api/admin/stacks/${f.id}`, { method: 'DELETE' })
    setSaving(false)
    if (!res.ok) return setError(res.error)
    router.push('/admin/stacks')
    router.refresh()
  }

  const available = products.filter((p) => !f.components.some((c) => c.productId === p.id))

  return (
    <form onSubmit={submit} className="max-w-4xl space-y-5" data-testid="stack-form">
      <div className="glass rounded-2xl p-6 space-y-4">
        <h2 className="font-semibold text-white/80">Stack</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <Input
            label="Name"
            required
            value={f.name}
            onChange={(e) => {
              const name = e.target.value
              setF((s) => ({ ...s, name, slug: slugTouched ? s.slug : slugify(name) }))
            }}
          />
          <Input
            label="Web address (/stacks/…)"
            required
            value={f.slug}
            hint={editing ? 'Changing it changes the page address; old links stop working.' : undefined}
            onChange={(e) => {
              setSlugTouched(true)
              up('slug', slugify(e.target.value))
            }}
          />
        </div>
        <Input label="One-line summary (shown on the card)" value={f.shortDesc} maxLength={200} onChange={(e) => up('shortDesc', e.target.value)} />
        <div>
          <label className="text-sm font-medium text-white/70 mb-1.5 block">Description (stack page)</label>
          <textarea
            value={f.description}
            maxLength={4000}
            rows={4}
            onChange={(e) => up('description', e.target.value)}
            className="w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        <div className="grid sm:grid-cols-3 gap-4 items-end">
          <div>
            <label className="text-sm font-medium text-white/70 mb-1.5 block">Card colour</label>
            <select value={f.accentClass ?? ''} onChange={(e) => up('accentClass', e.target.value || null)} className={selectCls}>
              <option value="">Neutral (default)</option>
              {accents.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
          <Input
            label="Display order"
            type="number"
            min={0}
            value={String(f.sortOrder)}
            hint="Lower numbers show first"
            onChange={(e) => up('sortOrder', Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          />
          <label className="flex items-center gap-3 cursor-pointer py-2.5">
            <input type="checkbox" checked={f.active} onChange={(e) => up('active', e.target.checked)} className="w-4 h-4 rounded accent-brand-500" />
            <span className="text-sm font-medium text-white/70">On the store</span>
          </label>
        </div>
        <ImageUpload label="Card image (optional; the standard vial is shown without one)" value={f.imageUrl} onChange={(url) => up('imageUrl', url)} allowUrl={false} />
      </div>

      <div className="glass rounded-2xl p-6 space-y-4">
        <h2 className="font-semibold text-white/80">Products in the stack</h2>
        <p className="text-xs text-white/45">
          &quot;Add stack to cart&quot; adds each product as its own line in the size picked here (the customer can change it unless it is locked).
          A product that is not on sale hides the stack until it is.
        </p>
        <div className="space-y-3">
          {f.components.map((c, i) => {
            const p = byId.get(c.productId)
            const sellable = p ? p.variants.filter((v) => v.price > 0) : []
            const warn = !p ? 'This product no longer exists' : p.status !== 'ACTIVE' ? `Not on sale (${p.status.toLowerCase()})` : sellable.length === 0 ? 'No size has a price' : null
            return (
              <div key={c.productId} className="rounded-xl border border-white/10 p-4 space-y-3" data-testid={`stack-component-${i}`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-white">
                      {i + 1}. {p?.name ?? 'Removed product'}
                    </p>
                    <p className="text-xs text-white/40">{p?.category ?? 'No category'}</p>
                    {warn && <p className="text-xs text-amber-300 mt-1">{warn}</p>}
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="p-1.5 rounded-lg hover:bg-white/10 text-white/50">
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="p-1.5 rounded-lg hover:bg-white/10 text-white/50">
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Remove"
                      onClick={() => setF((s) => ({ ...s, components: s.components.filter((_, j) => j !== i) }))}
                      className="p-1.5 rounded-lg hover:bg-red-500/20 text-red-300"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="grid sm:grid-cols-[1fr_auto_110px] gap-3 items-end">
                  <div>
                    <label className="text-xs font-medium text-white/60 mb-1 block">{c.lockSize ? 'Size (locked)' : 'Default size'}</label>
                    <select value={c.variantId ?? ''} onChange={(e) => upC(i, { variantId: e.target.value || null })} className={selectCls}>
                      <option value="">Cheapest size</option>
                      {(p?.variants ?? []).map((v) => (
                        <option key={v.id} value={v.id} disabled={v.price <= 0}>
                          {v.name} · {v.price > 0 ? money(v.price) : 'no price'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer py-2">
                    <input type="checkbox" checked={c.lockSize} onChange={(e) => upC(i, { lockSize: e.target.checked })} className="w-4 h-4 rounded accent-brand-500" />
                    <span className="text-xs text-white/70 flex items-center gap-1">
                      <Lock className="w-3 h-3" /> Lock size
                    </span>
                  </label>
                  <Input
                    label="Units per set"
                    type="number"
                    min={1}
                    max={10}
                    value={String(c.quantity)}
                    onChange={(e) => upC(i, { quantity: Math.min(10, Math.max(1, Math.floor(Number(e.target.value) || 1))) })}
                  />
                </div>
                <Input label="Caption under the product (optional)" value={c.blurb ?? ''} maxLength={200} onChange={(e) => upC(i, { blurb: e.target.value || null })} />
              </div>
            )
          })}
        </div>
        <div className="flex gap-2 items-end">
          <div className="flex-1">
            <label className="text-xs font-medium text-white/60 mb-1 block">Add a product</label>
            <select value={adding} onChange={(e) => setAdding(e.target.value)} className={selectCls} data-testid="stack-add-product">
              <option value="">Choose a product…</option>
              {available.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.status !== 'ACTIVE' ? ` (${p.status.toLowerCase()})` : ''}
                </option>
              ))}
            </select>
          </div>
          <Button type="button" variant="secondary" onClick={addComponent} disabled={!adding}>
            <Plus className="w-4 h-4" /> Add
          </Button>
        </div>
      </div>

      <div className="glass rounded-2xl p-6 space-y-4">
        <h2 className="font-semibold text-white/80">Price</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          {(
            [
              ['VOLUME', 'Volume tiers only', 'No set price; the products count toward the store-wide volume tiers.'],
              ['PERCENT', '% off the set', 'Each complete set in the cart gets this % off what the shopper pays.'],
              ['FIXED', 'Bundle price', 'A complete set costs this price at most. Sizes are locked.'],
            ] as const
          ).map(([v, label, help]) => (
            <label
              key={v}
              className={`rounded-xl border p-3 cursor-pointer ${f.pricing === v ? 'border-brand-400 bg-brand-500/10' : 'border-white/10 hover:border-white/25'}`}
            >
              <input
                type="radio"
                name="pricing"
                className="sr-only"
                checked={f.pricing === v}
                onChange={() =>
                  setF((s) => ({ ...s, pricing: v, components: v === 'FIXED' ? s.components.map((c) => ({ ...c, lockSize: true })) : s.components }))
                }
              />
              <span className="block text-sm font-semibold text-white">{label}</span>
              <span className="block text-xs text-white/50 mt-1">{help}</span>
            </label>
          ))}
        </div>
        {f.pricing === 'PERCENT' && (
          <Input label="% off each complete set" type="number" min={1} max={90} value={pct} onChange={(e) => setPct(e.target.value)} required />
        )}
        {f.pricing === 'FIXED' && <Input label="Price of one complete set ($)" type="number" step="0.01" min="0.01" value={setPrice} onChange={(e) => setSetPrice(e.target.value)} required />}
        <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 text-sm" data-testid="stack-price-preview">
          <div className="flex justify-between">
            <span className="text-white/60">Bought separately (regular prices, sizes above)</span>
            <span className="tabular-nums">{money(setValue)}</span>
          </div>
          {f.pricing !== 'VOLUME' && (
            <div className="flex justify-between mt-1 text-emerald-300">
              <span>Set price</span>
              <span className="tabular-nums">
                {money(preview.payCents)} {preview.offCents > 0 ? `(saves ${money(preview.offCents)})` : ''}
              </span>
            </div>
          )}
          <p className="text-xs text-white/40 mt-2">
            Members still get their member pricing, and pay whichever is lower. Units in a priced set do not also count toward the volume tiers. Discount codes apply on top.
          </p>
        </div>
      </div>

      <div className="glass rounded-2xl p-6 space-y-4">
        <h2 className="font-semibold text-white/80">Search engines (optional)</h2>
        <Input label="Page title" value={f.seoTitle ?? ''} maxLength={70} hint="Defaults to the stack name" onChange={(e) => up('seoTitle', e.target.value || null)} />
        <Input label="Description" value={f.seoDescription ?? ''} maxLength={170} hint="Defaults to the one-line summary" onChange={(e) => up('seoDescription', e.target.value || null)} />
      </div>

      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}
      {saved && <p className="text-sm text-emerald-300" role="status">{saved}</p>}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={saving}>
          <Save className="w-4 h-4" /> {saving ? 'Saving…' : editing ? 'Save stack' : 'Create stack'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.push('/admin/stacks')}>
          Back to stacks
        </Button>
        {editing && (
          <Button type="button" variant="ghost" onClick={remove} className="ml-auto text-red-300">
            <Trash2 className="w-4 h-4" /> Delete
          </Button>
        )}
      </div>
    </form>
  )
}
