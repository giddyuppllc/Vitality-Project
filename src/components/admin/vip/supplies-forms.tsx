'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { adminInput } from './admin-vip-ui'
import { ImageField } from './image-field'

/** Admin form for one clubhouse Supplies item (/admin/vip/supplies). */

const E = '/api/admin/vip/supplies'
const label = 'block text-sm text-white/60'

export interface SupplyFormItem {
  id: string
  name: string
  category: string
  description: string
  affiliateUrl: string | null
  imageUrl: string | null
  active: boolean
  sortOrder: number
}

export function SupplyForm({ item, categories }: { item?: SupplyFormItem; categories: { key: string; label: string }[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(!item)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState(item?.category ?? categories[0]?.key ?? 'DISPENSING')
  const [description, setDescription] = useState(item?.description ?? '')
  const [affiliateUrl, setAffiliateUrl] = useState(item?.affiliateUrl ?? '')
  const [imageUrl, setImageUrl] = useState(item?.imageUrl ?? '')
  const [active, setActive] = useState(item?.active ?? true)

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
        Edit
      </button>
    )
  }

  return (
    <form
      className={item ? 'mt-2 space-y-3 rounded-xl border border-white/10 p-4' : 'glass space-y-3 rounded-2xl p-5'}
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setMsg(null)
        const res = await fetch(E, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'upsert', id: item?.id, name, category, description, affiliateUrl, imageUrl, active, sortOrder: item?.sortOrder }),
        }).catch(() => null)
        const data = await res?.json().catch(() => ({}))
        setBusy(false)
        if (!res?.ok) return setMsg({ ok: false, text: data?.error || 'Failed' })
        setMsg({ ok: true, text: 'Saved.' })
        if (!item) {
          setName('')
          setDescription('')
          setAffiliateUrl('')
          setImageUrl('')
          setActive(true)
        }
        router.refresh()
      }}
    >
      {!item && <h2 className="font-semibold">New supply</h2>}
      <label className={label}>
        Name
        <input className={`${adminInput} mt-1`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      </label>
      <label className={label}>
        Category
        <select className={`${adminInput} mt-1`} value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </label>
      <label className={label}>
        Short description (lab hygiene, handling or disposal only)
        <textarea className={`${adminInput} mt-1`} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
      </label>
      <label className={label}>
        Amazon affiliate link
        <input className={`${adminInput} mt-1`} value={affiliateUrl} onChange={(e) => setAffiliateUrl(e.target.value)} maxLength={500} placeholder="https://link.amazon/…" />
        <span className="mt-1 block text-xs text-white/40">Leave empty and members see the item without a button.</span>
      </label>
      <ImageField
        value={imageUrl}
        onChange={setImageUrl}
        labelText="Picture (optional)"
        hint="Upload a picture you own. Without one the card shows the category illustration. Amazon’s product photos can’t be linked."
      />
      <label className="flex items-center gap-2 text-sm text-white/70">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="accent-brand-500" />
        Shown to members
      </label>
      {msg && <p role="status" className={msg.ok ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>{msg.text}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-400 disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {item ? 'Save supply' : 'Add supply'}
        </button>
        {item && (
          <button type="button" onClick={() => setOpen(false)} className="rounded-xl px-3 py-2 text-sm text-white/60 hover:bg-white/5">
            Close
          </button>
        )}
      </div>
    </form>
  )
}
