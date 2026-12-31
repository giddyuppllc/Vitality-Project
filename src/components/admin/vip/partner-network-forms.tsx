'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2, Upload } from 'lucide-react'
import { useTierLabels } from '@/components/tier-labels'
import { adminInput } from './admin-vip-ui'
import { ImageField } from './image-field'

/* Admin forms for participating partners (/admin/vip/partners/<id>/network,
   /admin/vip/partners/directory). Every call goes to
   /api/admin/vip/partners/network, which re-checks ADMIN and audit-logs. */

const API = '/api/admin/vip/partners/network'
const TIERS = ['CLUB', 'PLUS', 'PREMIUM'] as const
type Tier = (typeof TIERS)[number]
const label = 'block text-sm text-white/60'
const newKey = () => `pa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`

function useSubmit() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function send(body: unknown, okText = 'Saved.') {
    setBusy(true)
    setMsg(null)
    const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(false)
    if (!res?.ok) {
      setMsg({ ok: false, text: data?.error || 'Failed' })
      return null
    }
    setMsg({ ok: true, text: okText })
    router.refresh()
    return data
  }
  return { busy, msg, send, setMsg }
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null
  return (
    <p role="status" className={msg.ok ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>
      {msg.text}
    </p>
  )
}

function Submit({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-sm text-white/70">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-brand-500" />
      {children}
    </label>
  )
}

function move<T>(arr: T[], i: number, d: -1 | 1): T[] {
  const j = i + d
  if (j < 0 || j >= arr.length) return arr
  const next = arr.slice()
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

function MoveButtons({ onUp, onDown, name }: { onUp: () => void; onDown: () => void; name: string }) {
  return (
    <span className="inline-flex gap-1">
      <button type="button" onClick={onUp} className="rounded-lg bg-white/5 p-1.5 text-white/60 hover:bg-white/10" aria-label={`Move ${name} up`}>
        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button type="button" onClick={onDown} className="rounded-lg bg-white/5 p-1.5 text-white/60 hover:bg-white/10" aria-label={`Move ${name} down`}>
        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </span>
  )
}

// ─── Profile ───────────────────────────────────────────────────────────────

export interface ProfileInput {
  tagline: string | null
  synopsis: string
  coverUrl: string | null
  gallery: { url: string; caption: string | null }[]
  videoFileId: string | null
  videoUrl: string | null
  videoFileName?: string | null
  contactEmail: string | null
  contactPhone: string | null
  location: string | null
  socials: { label: string; url: string }[]
  published: boolean
  featured: boolean
  sortOrder: number
}

export function PartnerProfileForm({ partnerId, profile }: { partnerId: string; profile: ProfileInput | null }) {
  const { busy, msg, send } = useSubmit()
  const [tagline, setTagline] = useState(profile?.tagline ?? '')
  const [synopsis, setSynopsis] = useState(profile?.synopsis ?? '')
  const [coverUrl, setCoverUrl] = useState(profile?.coverUrl ?? '')
  const [gallery, setGallery] = useState(profile?.gallery.map((g) => ({ url: g.url, caption: g.caption ?? '' })) ?? [])
  const [videoFileId, setVideoFileId] = useState(profile?.videoFileId ?? '')
  const [videoName, setVideoName] = useState(profile?.videoFileName ?? '')
  const [videoUrl, setVideoUrl] = useState(profile?.videoUrl ?? '')
  const [videoBusy, setVideoBusy] = useState(false)
  const [videoErr, setVideoErr] = useState<string | null>(null)
  const [contactEmail, setContactEmail] = useState(profile?.contactEmail ?? '')
  const [contactPhone, setContactPhone] = useState(profile?.contactPhone ?? '')
  const [location, setLocation] = useState(profile?.location ?? '')
  const [socials, setSocials] = useState(profile?.socials ?? [])
  // An active partner with no profile row is already listed (points network),
  // so the first save keeps it listed unless the admin unticks Published.
  const [published, setPublished] = useState(profile?.published ?? true)
  const [featured, setFeatured] = useState(profile?.featured ?? false)
  const [sortOrder, setSortOrder] = useState(String(profile?.sortOrder ?? 0))

  return (
    <form
      className="glass space-y-4 rounded-2xl p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        await send(
          {
            op: 'profile.save',
            partnerId,
            profile: {
              tagline: tagline || null,
              synopsis,
              coverUrl: coverUrl || null,
              gallery: gallery.filter((g) => g.url.trim()).map((g) => ({ url: g.url.trim(), caption: g.caption || null })),
              videoFileId: videoFileId || null,
              videoUrl: videoUrl || null,
              contactEmail: contactEmail || null,
              contactPhone: contactPhone || null,
              location: location || null,
              socials: socials.filter((s) => s.label.trim() && s.url.trim()),
              published,
              featured,
              sortOrder: Math.round(Number(sortOrder) || 0),
            },
          },
          'Profile saved.',
        )
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Member profile</h2>
        <div className="flex flex-wrap gap-4">
          <Check checked={published} onChange={setPublished}>Published (members can see it)</Check>
          <Check checked={featured} onChange={setFeatured}>Featured (listed first)</Check>
        </div>
      </div>
      <label className={label}>
        Tagline
        <input className={`${adminInput} mt-1`} value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={160} />
      </label>
      <label className={label}>
        Synopsis (blank line = new paragraph; # heading, - bullet, **bold**, [text](https://…) links)
        <textarea className={`${adminInput} mt-1 font-mono`} rows={8} value={synopsis} onChange={(e) => setSynopsis(e.target.value)} maxLength={20000} />
      </label>
      <ImageField value={coverUrl} onChange={setCoverUrl} labelText="Cover image (wide)" />

      <fieldset className="space-y-2">
        <legend className="text-sm text-white/60">Gallery</legend>
        {gallery.length === 0 && <p className="text-xs text-white/40">No gallery images.</p>}
        {gallery.map((g, i) => (
          <div key={i} className="grid gap-2 rounded-xl border border-white/5 p-3 sm:grid-cols-[1fr_14rem_auto]">
            <ImageField value={g.url} onChange={(v) => setGallery((a) => a.map((x, k) => (k === i ? { ...x, url: v } : x)))} labelText={`Image ${i + 1}`} />
            <label className={label}>
              Caption
              <input className={`${adminInput} mt-1`} value={g.caption} maxLength={200} onChange={(e) => setGallery((a) => a.map((x, k) => (k === i ? { ...x, caption: e.target.value } : x)))} />
            </label>
            <span className="flex items-end gap-1">
              <MoveButtons name={`image ${i + 1}`} onUp={() => setGallery((a) => move(a, i, -1))} onDown={() => setGallery((a) => move(a, i, 1))} />
              <button type="button" onClick={() => setGallery((a) => a.filter((_, k) => k !== i))} className="rounded-lg bg-red-500/15 p-1.5 text-red-200 hover:bg-red-500/25" aria-label={`Remove image ${i + 1}`}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          </div>
        ))}
        {gallery.length < 24 && (
          <button type="button" onClick={() => setGallery((a) => [...a, { url: '', caption: '' }])} className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add image
          </button>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm text-white/60">Video (upload an MP4, max 25MB — or a YouTube / Vimeo link)</legend>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white/5 px-3 py-2 text-xs text-white/70 hover:bg-white/10">
            {videoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="h-3.5 w-3.5" aria-hidden="true" />}
            Upload MP4
            <input
              type="file"
              accept="video/mp4"
              className="sr-only"
              aria-label="Upload partner video"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                setVideoBusy(true)
                setVideoErr(null)
                const fd = new FormData()
                fd.append('file', f)
                const res = await fetch('/api/admin/vip/files', { method: 'POST', body: fd }).catch(() => null)
                const data = await res?.json().catch(() => ({}))
                setVideoBusy(false)
                if (!res?.ok) return setVideoErr(data?.error || 'Upload failed')
                if (data.file?.mimeType !== 'video/mp4') return setVideoErr('That file is not an MP4 video.')
                setVideoFileId(data.file.id)
                setVideoName(data.file.fileName)
              }}
            />
          </label>
          {videoFileId ? (
            <span className="text-white/70">
              {videoName || 'Uploaded video'}{' '}
              <button type="button" onClick={() => { setVideoFileId(''); setVideoName('') }} className="ml-1 text-xs text-red-300 hover:text-red-200">Remove</button>
            </span>
          ) : (
            <span className="text-xs text-white/40">No uploaded video.</span>
          )}
        </div>
        {videoErr && <p role="alert" className="text-xs text-red-300">{videoErr}</p>}
        <label className={label}>
          Or a YouTube / Vimeo link (used only when no MP4 is uploaded)
          <input className={`${adminInput} mt-1`} value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} maxLength={500} placeholder="https://" />
        </label>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          Contact email
          <input className={`${adminInput} mt-1`} type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} maxLength={200} />
        </label>
        <label className={label}>
          Contact phone
          <input className={`${adminInput} mt-1`} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} maxLength={40} />
        </label>
        <label className={label}>
          Location (shown instead of the address when set)
          <input className={`${adminInput} mt-1`} value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} />
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm text-white/60">Social links</legend>
        {socials.map((s, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <input className={`${adminInput} sm:w-40`} aria-label={`Social ${i + 1} label`} placeholder="Instagram" value={s.label} maxLength={40} onChange={(e) => setSocials((a) => a.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} />
            <input className={`${adminInput} flex-1`} aria-label={`Social ${i + 1} link`} placeholder="https://" value={s.url} maxLength={500} onChange={(e) => setSocials((a) => a.map((x, k) => (k === i ? { ...x, url: e.target.value } : x)))} />
            <button type="button" onClick={() => setSocials((a) => a.filter((_, k) => k !== i))} className="rounded-lg bg-red-500/15 px-2 text-red-200 hover:bg-red-500/25" aria-label={`Remove social ${i + 1}`}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
        {socials.length < 12 && (
          <button type="button" onClick={() => setSocials((a) => [...a, { label: '', url: '' }])} className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add link
          </button>
        )}
      </fieldset>

      <label className={`${label} max-w-[12rem]`}>
        Sort order (lower first)
        <input className={`${adminInput} mt-1`} type="number" step={1} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
      </label>
      <Msg msg={msg} />
      <Submit busy={busy}>Save profile</Submit>
    </form>
  )
}

// ─── Products ──────────────────────────────────────────────────────────────

export interface ProductInput {
  id: string
  name: string
  description: string
  sku: string | null
  imageUrl: string | null
  linkUrl: string | null
  active: boolean
  sortOrder: number
}

function ProductForm({ partnerId, product, onDone }: { partnerId: string; product?: ProductInput; onDone?: () => void }) {
  const { busy, msg, send } = useSubmit()
  const [name, setName] = useState(product?.name ?? '')
  const [description, setDescription] = useState(product?.description ?? '')
  const [sku, setSku] = useState(product?.sku ?? '')
  const [imageUrl, setImageUrl] = useState(product?.imageUrl ?? '')
  const [linkUrl, setLinkUrl] = useState(product?.linkUrl ?? '')
  const [active, setActive] = useState(product?.active ?? true)
  return (
    <form
      className="space-y-2 rounded-xl border border-white/5 p-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const body = { name, description, sku: sku || null, imageUrl: imageUrl || null, linkUrl: linkUrl || null, active, sortOrder: product?.sortOrder ?? 0 }
        const ok = await send(product ? { op: 'product.update', id: product.id, product: body } : { op: 'product.create', partnerId, product: body }, product ? 'Saved.' : 'Added.')
        if (ok && !product) {
          setName('')
          setDescription('')
          setSku('')
          setImageUrl('')
          setLinkUrl('')
        }
        if (ok) onDone?.()
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
        <label className={label}>
          Name
          <input className={`${adminInput} mt-1`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        </label>
        <label className={label}>
          SKU (optional)
          <input className={`${adminInput} mt-1`} value={sku} onChange={(e) => setSku(e.target.value)} maxLength={60} />
        </label>
      </div>
      <label className={label}>
        Short description
        <textarea className={`${adminInput} mt-1`} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
      </label>
      <ImageField value={imageUrl} onChange={setImageUrl} labelText="Image (optional)" />
      <label className={label}>
        Link (optional)
        <input className={`${adminInput} mt-1`} value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} maxLength={500} placeholder="https://" />
      </label>
      <Check checked={active} onChange={setActive}>Shown to members</Check>
      <Msg msg={msg} />
      <Submit busy={busy}>{product ? 'Save product' : 'Add product'}</Submit>
    </form>
  )
}

export function PartnerProductsEditor({ partnerId, products }: { partnerId: string; products: ProductInput[] }) {
  const { busy, msg, send } = useSubmit()
  const [editing, setEditing] = useState<string | null>(null)
  const [order, setOrder] = useState(products.map((p) => p.id))
  const byId = new Map(products.map((p) => [p.id, p]))
  const ordered = [...order.filter((id) => byId.has(id)), ...products.filter((p) => !order.includes(p.id)).map((p) => p.id)].map((id) => byId.get(id)!)
  const dirty = ordered.map((p) => p.id).join() !== products.map((p) => p.id).join()
  return (
    <div className="glass space-y-3 rounded-2xl p-5">
      <h2 className="font-semibold">Products & services</h2>
      {ordered.length === 0 && <p className="text-sm text-white/40">No products yet.</p>}
      <ul className="space-y-2">
        {ordered.map((p, i) => (
          <li key={p.id} className="rounded-xl border border-white/5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={p.active ? '' : 'opacity-50'}>
                <span className="font-medium">{p.name}</span>
                {p.sku && <span className="ml-2 text-xs text-white/40">{p.sku}</span>}
                {!p.active && <span className="ml-2 text-xs text-white/40">hidden</span>}
              </span>
              <span className="flex items-center gap-1">
                <MoveButtons name={p.name} onUp={() => setOrder(move(ordered.map((x) => x.id), i, -1))} onDown={() => setOrder(move(ordered.map((x) => x.id), i, 1))} />
                <button type="button" onClick={() => setEditing(editing === p.id ? null : p.id)} className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
                  {editing === p.id ? 'Close' : 'Edit'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (confirm(`Delete ${p.name}?`)) await send({ op: 'product.delete', id: p.id }, 'Deleted.')
                  }}
                  className="rounded-lg bg-red-500/15 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25"
                >
                  Delete
                </button>
              </span>
            </div>
            {editing === p.id && (
              <div className="mt-2">
                <ProductForm partnerId={partnerId} product={p} onDone={() => setEditing(null)} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {dirty && (
        <button type="button" disabled={busy} onClick={() => send({ op: 'reorder', kind: 'products', ids: ordered.map((p) => p.id) }, 'Order saved.')} className="rounded-xl bg-brand-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
          Save order
        </button>
      )}
      <Msg msg={msg} />
      <details className="rounded-xl">
        <summary className="cursor-pointer text-sm text-brand-300 hover:text-brand-200">Add a product or service</summary>
        <div className="mt-2">
          <ProductForm partnerId={partnerId} />
        </div>
      </details>
    </div>
  )
}

// ─── Offers ────────────────────────────────────────────────────────────────

type TierRow = { on: boolean; percent: string; code: string; note: string }
type ItemTier = { mode: 'price' | 'percent'; value: string }
type ItemRow = { productId: string; name: string; sku: string; regular: string; tiers: Record<Tier, ItemTier> }

export interface OfferInput {
  id: string
  title: string
  description: string
  terms: string
  kind: 'PERCENT' | 'SKU'
  redeemMethod: 'ONLINE' | 'CODE' | 'IN_PERSON'
  redeemUrl: string | null
  code: string | null
  tierValues: Partial<Record<Tier, { percent: number | null; code: string | null; note: string | null }>>
  items: { productId: string | null; name: string; sku: string | null; regularCents: number | null; tiers: Partial<Record<Tier, { priceCents: number | null; percent: number | null }>> }[]
  startsAt: string | null
  endsAt: string | null
  active: boolean
  sortOrder: number
}

const toLocal = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const num = (v: string) => (v.trim() === '' ? null : Number(v))

function blankItemTiers(): Record<Tier, ItemTier> {
  return { CLUB: { mode: 'price', value: '' }, PLUS: { mode: 'price', value: '' }, PREMIUM: { mode: 'price', value: '' } }
}

export function PartnerOfferForm({ partnerId, offer, products, onDone }: { partnerId: string; offer?: OfferInput; products: { id: string; name: string; sku: string | null }[]; onDone?: () => void }) {
  const n = useTierLabels()
  const { busy, msg, send } = useSubmit()
  const [title, setTitle] = useState(offer?.title ?? '')
  const [description, setDescription] = useState(offer?.description ?? '')
  const [terms, setTerms] = useState(offer?.terms ?? '')
  const [kind, setKind] = useState<'PERCENT' | 'SKU'>(offer?.kind ?? 'PERCENT')
  const [redeemMethod, setRedeemMethod] = useState<OfferInput['redeemMethod']>(offer?.redeemMethod ?? 'CODE')
  const [redeemUrl, setRedeemUrl] = useState(offer?.redeemUrl ?? '')
  const [code, setCode] = useState(offer?.code ?? '')
  const [tiers, setTiers] = useState<Record<Tier, TierRow>>(() => {
    const out = {} as Record<Tier, TierRow>
    for (const t of TIERS) {
      const v = offer?.tierValues[t]
      out[t] = { on: !!v || !offer, percent: v?.percent != null ? String(v.percent) : '', code: v?.code ?? '', note: v?.note ?? '' }
    }
    return out
  })
  const [items, setItems] = useState<ItemRow[]>(
    () =>
      offer?.items.map((it) => {
        const t = blankItemTiers()
        for (const k of TIERS) {
          const v = it.tiers[k]
          if (v?.priceCents != null) t[k] = { mode: 'price', value: (v.priceCents / 100).toFixed(2) }
          else if (v?.percent != null) t[k] = { mode: 'percent', value: String(v.percent) }
        }
        return { productId: it.productId ?? '', name: it.name, sku: it.sku ?? '', regular: it.regularCents != null ? (it.regularCents / 100).toFixed(2) : '', tiers: t }
      }) ?? [],
  )
  const [startsAt, setStartsAt] = useState(toLocal(offer?.startsAt ?? null))
  const [endsAt, setEndsAt] = useState(toLocal(offer?.endsAt ?? null))
  const [active, setActive] = useState(offer?.active ?? true)
  const setTier = (t: Tier, patch: Partial<TierRow>) => setTiers((s) => ({ ...s, [t]: { ...s[t], ...patch } }))
  const setItem = (i: number, patch: Partial<ItemRow>) => setItems((a) => a.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const setItemTier = (i: number, t: Tier, patch: Partial<ItemTier>) => setItems((a) => a.map((x, k) => (k === i ? { ...x, tiers: { ...x.tiers, [t]: { ...x.tiers[t], ...patch } } } : x)))

  return (
    <form
      className="space-y-4 rounded-xl border border-white/5 p-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const tierValues: Record<string, unknown> = {}
        for (const t of TIERS) {
          if (!tiers[t].on) continue
          tierValues[t] = { percent: kind === 'PERCENT' ? num(tiers[t].percent) : null, code: tiers[t].code || null, note: tiers[t].note || null }
        }
        const body = {
          title,
          description,
          terms,
          kind,
          redeemMethod,
          redeemUrl: redeemUrl || null,
          code: code || null,
          tierValues,
          items:
            kind === 'SKU'
              ? items.map((it) => ({
                  productId: it.productId || null,
                  name: it.name,
                  sku: it.sku || null,
                  regularCents: it.regular.trim() ? Math.round(Number(it.regular) * 100) : null,
                  tiers: Object.fromEntries(
                    TIERS.filter((t) => tiers[t].on && it.tiers[t].value.trim()).map((t) => [
                      t,
                      it.tiers[t].mode === 'price' ? { priceCents: Math.round(Number(it.tiers[t].value) * 100) } : { percent: Number(it.tiers[t].value) },
                    ]),
                  ),
                }))
              : [],
          startsAt: startsAt ? new Date(startsAt).toISOString() : null,
          endsAt: endsAt ? new Date(endsAt).toISOString() : null,
          active,
          sortOrder: offer?.sortOrder ?? 0,
        }
        const ok = await send(offer ? { op: 'offer.update', id: offer.id, offer: body } : { op: 'offer.create', partnerId, offer: body }, offer ? 'Offer saved.' : 'Offer added.')
        if (ok) onDone?.()
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Title
          <input className={`${adminInput} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={160} placeholder="Member pricing" />
        </label>
        <label className={label}>
          Kind
          <select className={`${adminInput} mt-1`} value={kind} onChange={(e) => setKind(e.target.value as 'PERCENT' | 'SKU')}>
            <option value="PERCENT">Percent off (a % per level)</option>
            <option value="SKU">Specific products (a price or % per level)</option>
          </select>
        </label>
      </div>
      <label className={label}>
        Description
        <textarea className={`${adminInput} mt-1`} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
      </label>

      <fieldset className="space-y-2">
        <legend className="text-sm text-white/60">Levels — tick the levels that get this offer; each can have its own value and code</legend>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-white/40">
                <th className="py-1">Level</th>
                {kind === 'PERCENT' && <th>% off</th>}
                <th>Code (blank = the shared code)</th>
                <th>Note shown to the level</th>
              </tr>
            </thead>
            <tbody>
              {TIERS.map((t) => (
                <tr key={t} className={tiers[t].on ? '' : 'opacity-50'}>
                  <td className="py-1 pr-2">
                    <Check checked={tiers[t].on} onChange={(v) => setTier(t, { on: v })}>{n[t]}</Check>
                  </td>
                  {kind === 'PERCENT' && (
                    <td className="pr-2">
                      <input className={adminInput} type="number" min={0} max={100} step={0.5} aria-label={`${n[t]} percent off`} value={tiers[t].percent} disabled={!tiers[t].on} onChange={(e) => setTier(t, { percent: e.target.value })} required={tiers[t].on} />
                    </td>
                  )}
                  <td className="pr-2">
                    <input className={adminInput} aria-label={`${n[t]} code`} value={tiers[t].code} maxLength={60} disabled={!tiers[t].on} onChange={(e) => setTier(t, { code: e.target.value })} />
                  </td>
                  <td>
                    <input className={adminInput} aria-label={`${n[t]} note`} value={tiers[t].note} maxLength={200} disabled={!tiers[t].on} onChange={(e) => setTier(t, { note: e.target.value })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>

      {kind === 'SKU' && (
        <fieldset className="space-y-2">
          <legend className="text-sm text-white/60">Products in this offer — member price ($) or % off for each ticked level</legend>
          {items.length === 0 && <p className="text-xs text-white/40">No products yet.</p>}
          {items.map((it, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-white/5 p-3">
              <div className="grid gap-2 sm:grid-cols-[1fr_8rem_8rem_auto]">
                <input className={adminInput} aria-label={`Product ${i + 1} name`} placeholder="Product name" value={it.name} maxLength={120} required onChange={(e) => setItem(i, { name: e.target.value })} />
                <input className={adminInput} aria-label={`Product ${i + 1} SKU`} placeholder="SKU" value={it.sku} maxLength={60} onChange={(e) => setItem(i, { sku: e.target.value })} />
                <input className={adminInput} aria-label={`Product ${i + 1} regular price`} placeholder="Regular $" type="number" min={0} step={0.01} value={it.regular} onChange={(e) => setItem(i, { regular: e.target.value })} />
                <span className="flex gap-1">
                  <MoveButtons name={`product ${i + 1}`} onUp={() => setItems((a) => move(a, i, -1))} onDown={() => setItems((a) => move(a, i, 1))} />
                  <button type="button" onClick={() => setItems((a) => a.filter((_, k) => k !== i))} className="rounded-lg bg-red-500/15 p-1.5 text-red-200 hover:bg-red-500/25" aria-label={`Remove product ${i + 1}`}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {TIERS.filter((t) => tiers[t].on).map((t) => (
                  <div key={t} className="flex gap-1">
                    <select className={`${adminInput} w-20`} aria-label={`${n[t]} value type for product ${i + 1}`} value={it.tiers[t].mode} onChange={(e) => setItemTier(i, t, { mode: e.target.value as 'price' | 'percent' })}>
                      <option value="price">$</option>
                      <option value="percent">%</option>
                    </select>
                    <input className={adminInput} type="number" min={0} step={0.01} max={it.tiers[t].mode === 'percent' ? 100 : undefined} aria-label={`${n[t]} value for product ${i + 1}`} placeholder={n[t]} value={it.tiers[t].value} onChange={(e) => setItemTier(i, t, { value: e.target.value })} />
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setItems((a) => [...a, { productId: '', name: '', sku: '', regular: '', tiers: blankItemTiers() }])} className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a product
            </button>
            {products.length > 0 && (
              <select
                className={`${adminInput} w-auto`}
                aria-label="Add one of the partner's products"
                value=""
                onChange={(e) => {
                  const p = products.find((x) => x.id === e.target.value)
                  if (p) setItems((a) => [...a, { productId: p.id, name: p.name, sku: p.sku ?? '', regular: '', tiers: blankItemTiers() }])
                }}
              >
                <option value="">Add from this partner’s products…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </fieldset>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          How members redeem
          <select className={`${adminInput} mt-1`} value={redeemMethod} onChange={(e) => setRedeemMethod(e.target.value as OfferInput['redeemMethod'])}>
            <option value="CODE">Show / enter the code</option>
            <option value="ONLINE">Online (link to the partner’s shop)</option>
            <option value="IN_PERSON">In person (member card)</option>
          </select>
        </label>
        <label className={label}>
          Shop link {redeemMethod === 'ONLINE' ? '(required)' : '(optional)'}
          <input className={`${adminInput} mt-1`} value={redeemUrl} onChange={(e) => setRedeemUrl(e.target.value)} maxLength={500} placeholder="https://" required={redeemMethod === 'ONLINE'} />
        </label>
        <label className={label}>
          Shared code (every ticked level)
          <input className={`${adminInput} mt-1`} value={code} onChange={(e) => setCode(e.target.value)} maxLength={60} />
        </label>
      </div>
      <label className={label}>
        Terms (shown in small print)
        <textarea className={`${adminInput} mt-1`} rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={4000} />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          Starts (optional)
          <input className={`${adminInput} mt-1`} type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
        </label>
        <label className={label}>
          Ends (optional)
          <input className={`${adminInput} mt-1`} type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </label>
        <div className="pt-6">
          <Check checked={active} onChange={setActive}>Active</Check>
        </div>
      </div>
      <Msg msg={msg} />
      <Submit busy={busy}>{offer ? 'Save offer' : 'Add offer'}</Submit>
    </form>
  )
}

export function PartnerOffersEditor({ partnerId, offers, products }: { partnerId: string; offers: (OfferInput & { summary: string; live: boolean })[]; products: { id: string; name: string; sku: string | null }[] }) {
  const { busy, msg, send } = useSubmit()
  const [editing, setEditing] = useState<string | null>(null)
  const [order, setOrder] = useState(offers.map((o) => o.id))
  const byId = new Map(offers.map((o) => [o.id, o]))
  const ordered = [...order.filter((id) => byId.has(id)), ...offers.filter((o) => !order.includes(o.id)).map((o) => o.id)].map((id) => byId.get(id)!)
  const dirty = ordered.map((o) => o.id).join() !== offers.map((o) => o.id).join()
  return (
    <div className="glass space-y-3 rounded-2xl p-5">
      <h2 className="font-semibold">Member offers</h2>
      {ordered.length === 0 && <p className="text-sm text-white/40">No offers yet — members see the profile without pricing.</p>}
      <ul className="space-y-2">
        {ordered.map((o, i) => (
          <li key={o.id} className="rounded-xl border border-white/5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={o.live ? '' : 'opacity-60'}>
                <span className="font-medium">{o.title}</span>
                <span className="ml-2 text-xs text-white/50">{o.summary}</span>
                {!o.live && <span className="ml-2 text-xs text-amber-200">not live</span>}
              </span>
              <span className="flex items-center gap-1">
                <MoveButtons name={o.title} onUp={() => setOrder(move(ordered.map((x) => x.id), i, -1))} onDown={() => setOrder(move(ordered.map((x) => x.id), i, 1))} />
                <button type="button" onClick={() => setEditing(editing === o.id ? null : o.id)} className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
                  {editing === o.id ? 'Close' : 'Edit'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (confirm(`Delete the offer “${o.title}”?`)) await send({ op: 'offer.delete', id: o.id }, 'Deleted.')
                  }}
                  className="rounded-lg bg-red-500/15 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25"
                >
                  Delete
                </button>
              </span>
            </div>
            {editing === o.id && (
              <div className="mt-2">
                <PartnerOfferForm partnerId={partnerId} offer={o} products={products} onDone={() => setEditing(null)} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {dirty && (
        <button type="button" disabled={busy} onClick={() => send({ op: 'reorder', kind: 'offers', ids: ordered.map((o) => o.id) }, 'Order saved.')} className="rounded-xl bg-brand-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
          Save order
        </button>
      )}
      <Msg msg={msg} />
      <details>
        <summary className="cursor-pointer text-sm text-brand-300 hover:text-brand-200">Add an offer</summary>
        <div className="mt-2">
          <PartnerOfferForm partnerId={partnerId} products={products} />
        </div>
      </details>
    </div>
  )
}

// ─── Announce ──────────────────────────────────────────────────────────────

export function PartnerAnnounceForm({
  partnerId,
  partnerName,
  lastAnnouncedAt,
  emailSwitchOn,
  blocked,
}: {
  partnerId: string
  partnerName: string
  lastAnnouncedAt: string | null
  emailSwitchOn: boolean
  /** Why announcing is not possible right now (inactive / draft), if so. */
  blocked: string | null
}) {
  const n = useTierLabels()
  const { busy, msg, send } = useSubmit()
  // One key per form load; a double click or a retry sends the same key and
  // the server returns the first announcement instead of a second one.
  const [key, setKey] = useState(newKey)
  const [title, setTitle] = useState(`New participating partner: ${partnerName}`)
  const [body, setBody] = useState('')
  const [tiers, setTiers] = useState<Record<Tier, boolean>>({ CLUB: true, PLUS: true, PREMIUM: true })
  const [sendEmail, setSendEmail] = useState(false)
  const [again, setAgain] = useState(false)
  return (
    <form
      className="glass space-y-3 rounded-2xl p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        const chosen = TIERS.filter((t) => tiers[t])
        if (!confirm(`Send this notice to every active ${chosen.map((t) => n[t]).join(', ')} member${sendEmail ? ' (in-app and email)' : ' (in-app)'}?`)) return
        const data = await send({ op: 'announce', partnerId, idempotencyKey: key, title, body, tiers: chosen, sendEmail, again }, 'Announced.')
        if (data?.announcement) setKey(newKey())
      }}
    >
      <h2 className="font-semibold">Announce this partner</h2>
      {lastAnnouncedAt && <p className="text-xs text-amber-200">Already announced on {new Date(lastAnnouncedAt).toLocaleString()}.</p>}
      {blocked ? (
        <p className="text-sm text-white/50">{blocked}</p>
      ) : (
        <>
          <label className={label}>
            Notice title
            <input className={`${adminInput} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={160} />
          </label>
          <label className={label}>
            Message (first line shows in the notice; the email uses up to four paragraphs)
            <textarea className={`${adminInput} mt-1`} rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} />
          </label>
          <fieldset className="flex flex-wrap gap-4">
            <legend className="mb-1 text-sm text-white/60">Levels</legend>
            {TIERS.map((t) => (
              <Check key={t} checked={tiers[t]} onChange={(v) => setTiers((s) => ({ ...s, [t]: v }))}>{n[t]}</Check>
            ))}
          </fieldset>
          <Check checked={sendEmail} onChange={setSendEmail}>Also email it (respects each member’s email choices)</Check>
          {sendEmail && !emailSwitchOn && (
            <p className="text-xs text-amber-200">The “New participating partner” email is switched off at Clubhouse → Notifications, so only the in-app notice will go out until it is switched on.</p>
          )}
          {lastAnnouncedAt && <Check checked={again} onChange={setAgain}>Announce again</Check>}
          <Msg msg={msg} />
          <Submit busy={busy}>Send announcement</Submit>
        </>
      )}
    </form>
  )
}

// ─── Directory order ───────────────────────────────────────────────────────

export function PartnerDirectoryOrder({ rows }: { rows: { id: string; name: string; status: string; featured: boolean }[] }) {
  const { busy, msg, send } = useSubmit()
  const [order, setOrder] = useState(rows.map((r) => r.id))
  const byId = new Map(rows.map((r) => [r.id, r]))
  const ordered = order.filter((id) => byId.has(id)).map((id) => byId.get(id)!)
  const dirty = order.join() !== rows.map((r) => r.id).join()
  if (!rows.length) return <p className="text-sm text-white/40">No partners yet.</p>
  return (
    <div className="space-y-3">
      <ol className="divide-y divide-white/5 rounded-2xl border border-white/5">
        {ordered.map((r, i) => (
          <li key={r.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
            <span>
              <span className="mr-2 text-white/40">{i + 1}.</span>
              {r.name}
              <span className="ml-2 text-xs text-white/40">{r.status}{r.featured ? ' · featured (always listed first)' : ''}</span>
            </span>
            <MoveButtons name={r.name} onUp={() => setOrder((o) => move(o, i, -1))} onDown={() => setOrder((o) => move(o, i, 1))} />
          </li>
        ))}
      </ol>
      {dirty && (
        <button type="button" disabled={busy} onClick={() => send({ op: 'reorder', kind: 'partners', ids: order }, 'Order saved.')} className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
          Save order
        </button>
      )}
      <Msg msg={msg} />
    </div>
  )
}
