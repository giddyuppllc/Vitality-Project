'use client'

import { useRouter } from 'next/navigation'
import { useMemo, useRef, useState } from 'react'
import { Loader2, Plus, Trash2, Upload, X } from 'lucide-react'
import { TierAccessOptions } from '@/components/tier-labels'
import { adminInput } from './admin-vip-ui'
import { ImageField } from './image-field'

/**
 * Admin forms for the knowledge section (/admin/vip/knowledge): product
 * synopses, research topics and the video library (chunked uploads).
 */

type Tier = 'CLUB' | 'PLUS' | 'PREMIUM'
export interface Option {
  id: string
  label: string
  hint?: string
}

const label = 'block text-sm text-white/60'
const API = '/api/admin/vip/knowledge'

// ─── shared bits ────────────────────────────────────────────────────────────

/**
 * POST JSON to an admin endpoint. A 409 carrying `compliance` (wording that
 * reads like use instructions or a medical claim) asks the admin to confirm,
 * then resends with complianceAck.
 */
function useSubmit() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function send(endpoint: string, body: Record<string, unknown>, okText = 'Saved.'): Promise<Record<string, unknown> | null> {
    setBusy(true)
    setMsg(null)
    try {
      let res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      let data = await res.json().catch(() => ({}))
      if (res.status === 409 && data?.compliance) {
        if (!confirm(`${data.error}\n\nPublish anyway?`)) {
          setMsg({ ok: false, text: data.error })
          return null
        }
        res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, complianceAck: true }) })
        data = await res.json().catch(() => ({}))
      }
      if (!res.ok) {
        if (res.status === 401) window.dispatchEvent(new CustomEvent('vp-admin-reauth', { detail: {} }))
        setMsg({ ok: false, text: data?.error || `Request failed (${res.status})` })
        return null
      }
      setMsg({ ok: true, text: okText })
      router.refresh()
      return data
    } catch {
      setMsg({ ok: false, text: 'Network error — check your connection and try again.' })
      return null
    } finally {
      setBusy(false)
    }
  }
  return { busy, msg, send }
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

/** Pick several items (products, topics, videos, lessons) from a searchable list; order = pick order. */
export function MultiPick({ title, options, value, onChange, empty }: { title: string; options: Option[]; value: string[]; onChange: (ids: string[]) => void; empty: string }) {
  const [q, setQ] = useState('')
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options])
  const shown = options.filter((o) => !value.includes(o.id) && (!q || `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q.toLowerCase()))).slice(0, 50)
  return (
    <fieldset className="space-y-2 rounded-xl border border-white/10 p-3">
      <legend className="px-1 text-sm text-white/60">{title}</legend>
      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((id) => (
            <li key={id} className="inline-flex items-center gap-1 rounded-full bg-brand-500/20 py-0.5 pl-2.5 pr-1 text-xs text-white">
              {byId.get(id)?.label ?? 'Removed item'}
              <button type="button" onClick={() => onChange(value.filter((x) => x !== id))} className="rounded-full p-0.5 hover:bg-white/10" aria-label={`Remove ${byId.get(id)?.label ?? 'item'}`}>
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-white/40">None picked.</p>
      )}
      {options.length === 0 ? (
        <p className="text-xs text-white/40">{empty}</p>
      ) : (
        <>
          <input className={adminInput} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search to add…" aria-label={`Search ${title.toLowerCase()}`} />
          {(q || options.length <= 12) && shown.length > 0 && (
            <ul className="max-h-48 space-y-0.5 overflow-y-auto">
              {shown.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => onChange([...value, o.id])} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm text-white/75 hover:bg-white/5">
                    <Plus className="h-3.5 w-3.5 shrink-0 text-brand-300" aria-hidden="true" />
                    <span className="truncate">{o.label}</span>
                    {o.hint && <span className="ml-auto shrink-0 text-xs text-white/40">{o.hint}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </fieldset>
  )
}

/** Delete button with a confirm, then navigate. */
export function KnowledgeDelete({ endpoint, body, confirmText, after }: { endpoint: string; body: Record<string, unknown>; confirmText: string; after: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (!confirm(confirmText)) return
          setBusy(true)
          setErr(null)
          const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
          setBusy(false)
          if (!res?.ok) {
            const d = await res?.json().catch(() => ({}))
            return setErr(d?.error || 'Delete failed')
          }
          router.push(after)
          router.refresh()
        }}
        className="inline-flex items-center gap-1.5 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200 hover:bg-red-500/25 disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
        Delete
      </button>
      {err && <span className="text-xs text-red-300">{err}</span>}
    </span>
  )
}

// ─── Product synopsis ───────────────────────────────────────────────────────

export interface SynopsisInput {
  overview: string
  background: string
  researchAreas: string[]
  references: { title: string; url: string }[]
  published: boolean
  lastReviewedAt: string | null
  topicIds: string[]
  videoIds: string[]
}

export function SynopsisForm({
  productId,
  initial,
  exists,
  starter,
  topics,
  videos,
}: {
  productId: string
  initial: SynopsisInput
  exists: boolean
  /** The built-in library entry for this slug, to start from. */
  starter: { overview: string; background: string; researchAreas: string[]; references: { title: string; url: string }[] } | null
  topics: Option[]
  videos: Option[]
}) {
  const { busy, msg, send } = useSubmit()
  const [overview, setOverview] = useState(initial.overview)
  const [background, setBackground] = useState(initial.background)
  const [areas, setAreas] = useState(initial.researchAreas.join('\n'))
  const [refs, setRefs] = useState(initial.references.length ? initial.references : [{ title: '', url: '' }])
  const [published, setPublished] = useState(initial.published)
  const [reviewed, setReviewed] = useState(initial.lastReviewedAt ?? '')
  const [topicIds, setTopicIds] = useState(initial.topicIds)
  const [videoIds, setVideoIds] = useState(initial.videoIds)
  const today = new Date().toISOString().slice(0, 10)

  return (
    <form
      className="glass space-y-4 rounded-2xl p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        await send(`${API}/synopses`, {
          op: 'upsert',
          productId,
          overview,
          background,
          researchAreas: areas.split('\n'),
          references: refs.filter((r) => r.url.trim()),
          published,
          lastReviewedAt: reviewed || null,
          topicIds,
          videoIds,
        })
      }}
    >
      {starter && !overview && !background && !areas && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-400/30 bg-brand-500/10 p-3 text-sm text-white/80">
          <span>This product has a built-in library entry. Start from it and edit?</span>
          <button
            type="button"
            className="rounded-lg bg-brand-500/30 px-3 py-1.5 text-xs font-semibold hover:bg-brand-500/40"
            onClick={() => {
              setOverview(starter.overview)
              setBackground(starter.background)
              setAreas(starter.researchAreas.join('\n'))
              if (starter.references.length) setRefs(starter.references)
            }}
          >
            Start from library entry
          </button>
        </div>
      )}
      <label className={label}>
        Overview (blank line = new paragraph)
        <textarea className={`${adminInput} mt-1`} rows={6} value={overview} onChange={(e) => setOverview(e.target.value)} maxLength={20000} />
      </label>
      <label className={label}>
        Research background
        <textarea className={`${adminInput} mt-1`} rows={5} value={background} onChange={(e) => setBackground(e.target.value)} maxLength={20000} />
      </label>
      <label className={label}>
        Key research areas (one per line)
        <textarea className={`${adminInput} mt-1`} rows={5} value={areas} onChange={(e) => setAreas(e.target.value)} maxLength={12000} />
      </label>

      <fieldset className="space-y-2 rounded-xl border border-white/10 p-3">
        <legend className="px-1 text-sm text-white/60">References (https link or DOI)</legend>
        {refs.map((r, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input className={adminInput} value={r.title} onChange={(e) => setRefs(refs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} placeholder="Title, journal, year" aria-label={`Reference ${i + 1} title`} maxLength={300} />
            <input className={adminInput} value={r.url} onChange={(e) => setRefs(refs.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} placeholder="https://… or 10.xxxx/…" aria-label={`Reference ${i + 1} link`} maxLength={500} />
            <button type="button" onClick={() => setRefs(refs.length > 1 ? refs.filter((_, j) => j !== i) : [{ title: '', url: '' }])} className="rounded-lg px-2 text-white/50 hover:bg-white/5 hover:text-white" aria-label={`Remove reference ${i + 1}`}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setRefs([...refs, { title: '', url: '' }])} className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add reference
        </button>
      </fieldset>

      <MultiPick title="Related research topics" options={topics} value={topicIds} onChange={setTopicIds} empty="No research topics yet — add them under Topics." />
      <MultiPick title="Related videos" options={videos} value={videoIds} onChange={setVideoIds} empty="No videos yet — add them under Videos." />

      <div className="flex flex-wrap items-end gap-4">
        <label className={label}>
          Last reviewed
          <span className="mt-1 flex gap-2">
            <input type="date" className={`${adminInput} w-44`} value={reviewed} onChange={(e) => setReviewed(e.target.value)} max={today} />
            <button type="button" onClick={() => setReviewed(today)} className="rounded-xl bg-white/5 px-3 text-xs text-white/70 hover:bg-white/10">
              Today
            </button>
          </span>
        </label>
        <Check checked={published} onChange={setPublished}>Published (members see it)</Check>
      </div>
      <p className="text-xs text-white/45">
        Describe what research has studied and where the evidence stands. No amounts, schedules, how-to-use details or treatment claims — the page always carries the research-use-only line.
      </p>
      <Msg msg={msg} />
      <div className="flex flex-wrap items-center gap-2">
        <Submit busy={busy}>Save synopsis</Submit>
        {exists && <KnowledgeDelete endpoint={`${API}/synopses`} body={{ op: 'delete', productId }} confirmText="Delete this synopsis? Related topics and videos stay linked." after="/admin/vip/knowledge" />}
      </div>
    </form>
  )
}

// ─── Research topic ─────────────────────────────────────────────────────────

export interface TopicInput {
  id?: string
  title: string
  slug: string
  summary: string
  body: string
  coverImage: string
  tags: string[]
  minTier: Tier
  published: boolean
  featured: boolean
  sortOrder: number
  productIds: string[]
  videoIds: string[]
}

export function TopicForm({ initial, products, videos }: { initial?: TopicInput; products: Option[]; videos: Option[] }) {
  const router = useRouter()
  const { busy, msg, send } = useSubmit()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [slug, setSlug] = useState(initial?.slug ?? '')
  const [summary, setSummary] = useState(initial?.summary ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [coverImage, setCoverImage] = useState(initial?.coverImage ?? '')
  const [tags, setTags] = useState((initial?.tags ?? []).join(', '))
  const [minTier, setMinTier] = useState<Tier>(initial?.minTier ?? 'CLUB')
  const [published, setPublished] = useState(initial?.published ?? false)
  const [featured, setFeatured] = useState(initial?.featured ?? false)
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [productIds, setProductIds] = useState(initial?.productIds ?? [])
  const [videoIds, setVideoIds] = useState(initial?.videoIds ?? [])

  return (
    <form
      className="glass space-y-4 rounded-2xl p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        const d = await send(`${API}/topics`, {
          op: 'upsert',
          id: initial?.id,
          title,
          slug: slug || undefined,
          summary,
          body,
          coverImage,
          tags,
          minTier,
          published,
          featured,
          sortOrder: Number(sortOrder) || 0,
          productIds,
          videoIds,
        })
        if (d && !initial?.id && typeof d.id === 'string') router.push(`/admin/vip/knowledge/topics/${d.id}`)
        else if (d && typeof d.slug === 'string') setSlug(d.slug)
      }}
    >
      {!initial?.id && <h2 className="font-semibold">New research topic</h2>}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <label className={label}>
          Title
          <input className={`${adminInput} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160} />
        </label>
        <label className={label}>
          Slug (blank = from title)
          <input className={`${adminInput} mt-1`} value={slug} onChange={(e) => setSlug(e.target.value)} maxLength={80} />
        </label>
      </div>
      <label className={label}>
        Summary (shown on the card and at the top)
        <textarea className={`${adminInput} mt-1`} rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} />
      </label>
      <label className={label}>
        Body — markdown: # heading, **bold**, *italic*, - lists, 1. lists, [text](https://…)
        <textarea className={`${adminInput} mt-1 font-mono text-[13px]`} rows={14} value={body} onChange={(e) => setBody(e.target.value)} maxLength={100000} />
      </label>
      <ImageField labelText="Cover image" value={coverImage} onChange={setCoverImage} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          Tags (comma separated)
          <input className={`${adminInput} mt-1`} value={tags} onChange={(e) => setTags(e.target.value)} maxLength={1000} />
        </label>
        <label className={label}>
          Access
          <select className={`${adminInput} mt-1`} value={minTier} onChange={(e) => setMinTier(e.target.value as Tier)}>
            <TierAccessOptions />
          </select>
        </label>
        <label className={label}>
          Sort
          <input className={`${adminInput} mt-1`} type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </label>
      </div>
      <MultiPick title="Linked products" options={products} value={productIds} onChange={setProductIds} empty="No active store products." />
      <MultiPick title="Embedded videos" options={videos} value={videoIds} onChange={setVideoIds} empty="No videos yet — add them under Videos." />
      <div className="flex flex-wrap gap-4">
        <Check checked={published} onChange={setPublished}>Published</Check>
        <Check checked={featured} onChange={setFeatured}>Featured (pinned first)</Check>
      </div>
      <Msg msg={msg} />
      <div className="flex flex-wrap items-center gap-2">
        <Submit busy={busy}>{initial?.id ? 'Save topic' : 'Create topic'}</Submit>
        {initial?.id && <KnowledgeDelete endpoint={`${API}/topics`} body={{ op: 'delete', id: initial.id }} confirmText="Delete this research topic?" after="/admin/vip/knowledge/topics" />}
      </div>
    </form>
  )
}

// ─── Video ──────────────────────────────────────────────────────────────────

export interface VideoInput {
  id?: string
  title: string
  description: string
  source: 'FILE' | 'URL'
  file: { fileName: string; sizeBytes: number } | null
  externalUrl: string
  posterUrl: string
  durationSeconds: number | null
  category: string
  tags: string[]
  minTier: Tier
  published: boolean
  sortOrder: number
  productIds: string[]
  topicIds: string[]
  lessonIds: string[]
}

function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

function fmtDur(s: number | null): string {
  if (!s) return ''
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

function parseDur(v: string): number | null {
  const parts = v.trim().split(':')
  if (!v.trim() || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null
  return parts.reduce((a, p) => a * 60 + Number(p), 0) || null
}

const MAX_VIDEO = 2 * 1024 ** 3
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Chunked upload straight from the browser: init → PUT each chunk at its
 * offset (retrying a dropped chunk, resuming from what the server has) →
 * complete. Nothing big ever sits in one request.
 */
async function uploadVideo(file: File, onProgress: (pct: number) => void, signal: { cancelled: boolean }): Promise<{ id: string; fileName: string; sizeBytes: number }> {
  const post = async (body: unknown) => {
    const res = await fetch(`${API}/uploads`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(d.error || `Upload failed (${res.status})`)
    return d
  }
  const init = await post({ op: 'init', fileName: file.name, sizeBytes: file.size })
  const uploadId: string = init.uploadId
  const chunk: number = init.chunkBytes
  let offset = 0
  try {
    while (offset < file.size) {
      if (signal.cancelled) throw new Error('Upload cancelled')
      const end = Math.min(file.size, offset + chunk)
      let attempt = 0
      for (;;) {
        const res = await fetch(`${API}/uploads/${uploadId}?offset=${offset}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file.slice(offset, end),
        }).catch(() => null)
        if (res?.ok) {
          const d = await res.json()
          offset = d.receivedBytes
          break
        }
        attempt += 1
        if (res && res.status < 500 && res.status !== 409 && res.status !== 429) {
          const d = await res.json().catch(() => ({}))
          throw new Error(d.error || `Upload failed (${res.status})`)
        }
        if (attempt > 6) throw new Error('The connection keeps dropping — try the upload again.')
        await sleep(500 * 2 ** attempt)
        // Resume from what actually arrived.
        const st = await fetch(`${API}/uploads?id=${uploadId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        if (st && typeof st.receivedBytes === 'number') offset = st.receivedBytes
        if (offset >= end) break
      }
      onProgress(Math.round((offset / file.size) * 100))
    }
    const done = await post({ op: 'complete', uploadId })
    return { id: done.upload.id, fileName: done.upload.fileName, sizeBytes: done.upload.sizeBytes }
  } catch (err) {
    await fetch(`${API}/uploads`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'abort', uploadId }) }).catch(() => undefined)
    throw err
  }
}

export function VideoForm({
  initial,
  products,
  topics,
  lessons,
  categories,
  previewSrc,
}: {
  initial?: VideoInput
  products: Option[]
  topics: Option[]
  lessons: Option[]
  categories: string[]
  /** Admin preview of the stored file (admin host). */
  previewSrc?: string | null
}) {
  const router = useRouter()
  const { busy, msg, send } = useSubmit()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [source, setSource] = useState<'FILE' | 'URL'>(initial?.source ?? 'FILE')
  const [externalUrl, setExternalUrl] = useState(initial?.externalUrl ?? '')
  const [posterUrl, setPosterUrl] = useState(initial?.posterUrl ?? '')
  const [duration, setDuration] = useState(fmtDur(initial?.durationSeconds ?? null))
  const [category, setCategory] = useState(initial?.category ?? '')
  const [tags, setTags] = useState((initial?.tags ?? []).join(', '))
  const [minTier, setMinTier] = useState<Tier>(initial?.minTier ?? 'CLUB')
  const [published, setPublished] = useState(initial?.published ?? false)
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [productIds, setProductIds] = useState(initial?.productIds ?? [])
  const [topicIds, setTopicIds] = useState(initial?.topicIds ?? [])
  const [lessonIds, setLessonIds] = useState(initial?.lessonIds ?? [])
  const [upload, setUpload] = useState<{ id: string; fileName: string; sizeBytes: number } | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [upErr, setUpErr] = useState<string | null>(null)
  const signal = useRef({ cancelled: false })
  const input = useRef<HTMLInputElement>(null)
  const current = upload ?? initial?.file ?? null

  async function pick(file: File) {
    setUpErr(null)
    if (file.size > MAX_VIDEO) return setUpErr('Video is too large (max 2 GB).')
    if (!/\.(mp4|m4v|webm|mov)$/i.test(file.name)) return setUpErr('Upload an MP4, WebM or MOV video.')
    // Read the running time from the file itself.
    const url = URL.createObjectURL(file)
    const probe = document.createElement('video')
    probe.preload = 'metadata'
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0 && !duration) setDuration(fmtDur(Math.round(probe.duration)))
      URL.revokeObjectURL(url)
    }
    probe.onerror = () => URL.revokeObjectURL(url)
    probe.src = url
    if (!title) setTitle(file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' '))
    signal.current = { cancelled: false }
    setProgress(0)
    try {
      setUpload(await uploadVideo(file, setProgress, signal.current))
    } catch (e) {
      setUpErr((e as Error).message)
    } finally {
      setProgress(null)
    }
  }

  return (
    <form
      className="glass space-y-4 rounded-2xl p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        if (progress !== null) return
        const d = await send(`${API}/videos`, {
          op: 'upsert',
          id: initial?.id,
          title,
          description,
          source,
          uploadId: source === 'FILE' ? (upload?.id ?? null) : null,
          externalUrl: source === 'URL' ? externalUrl : null,
          posterUrl,
          durationSeconds: parseDur(duration),
          category,
          tags,
          minTier,
          published,
          sortOrder: Number(sortOrder) || 0,
          productIds,
          topicIds,
          lessonIds,
        })
        if (d) {
          setUpload(null)
          if (!initial?.id && typeof d.id === 'string') router.push(`/admin/vip/knowledge/videos/${d.id}`)
        }
      }}
    >
      {!initial?.id && <h2 className="font-semibold">New video</h2>}
      <label className={label}>
        Title
        <input className={`${adminInput} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
      </label>
      <div className="flex gap-4" role="radiogroup" aria-label="Video source">
        <label className="flex items-center gap-2 text-sm text-white/70">
          <input type="radio" checked={source === 'FILE'} onChange={() => setSource('FILE')} className="accent-brand-500" /> Upload a file (hosted on our server)
        </label>
        <label className="flex items-center gap-2 text-sm text-white/70">
          <input type="radio" checked={source === 'URL'} onChange={() => setSource('URL')} className="accent-brand-500" /> Video link
        </label>
      </div>

      {source === 'FILE' ? (
        <div className="space-y-2 rounded-xl border border-white/10 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={progress !== null}
              onClick={() => input.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 disabled:opacity-50"
            >
              {progress !== null ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
              {current ? 'Replace video file' : 'Upload video file'}
            </button>
            {current && progress === null && (
              <span className="text-xs text-white/60">
                {current.fileName} · {fmtBytes(current.sizeBytes)}
                {upload && ' · uploaded, save to attach'}
              </span>
            )}
            {progress !== null && (
              <span className="flex items-center gap-2 text-xs text-white/70">
                <span className="h-1.5 w-40 overflow-hidden rounded-full bg-white/10">
                  <span className="block h-full bg-brand-400 transition-[width]" style={{ width: `${progress}%` }} />
                </span>
                {progress}%
                <button type="button" onClick={() => (signal.current.cancelled = true)} className="underline hover:text-white">
                  cancel
                </button>
              </span>
            )}
          </div>
          <input
            ref={input}
            type="file"
            accept=".mp4,.m4v,.webm,.mov,video/mp4,video/webm,video/quicktime"
            className="sr-only"
            aria-label="Choose a video file"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void pick(f)
            }}
          />
          <p className="text-xs text-white/40">MP4, WebM or MOV · up to 2 GB · stored on our own server, streamed only to members at the chosen level. MP4 (H.264) plays everywhere.</p>
          {upErr && <p className="text-xs text-red-300">{upErr}</p>}
          {previewSrc && !upload && (
            <video controls preload="metadata" className="mt-2 aspect-video w-full max-w-md rounded-xl bg-black" src={previewSrc} aria-label="Preview" />
          )}
        </div>
      ) : (
        <label className={label}>
          Video link (YouTube, Vimeo or a direct https video file)
          <input className={`${adminInput} mt-1`} value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} maxLength={1000} placeholder="https://" />
        </label>
      )}

      <label className={label}>
        Description
        <textarea className={`${adminInput} mt-1`} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={10000} />
      </label>
      <ImageField labelText="Poster image" value={posterUrl} onChange={setPosterUrl} hint="Shown before the video plays and on library cards." />
      <div className="grid gap-3 sm:grid-cols-4">
        <label className={label}>
          Duration (m:ss)
          <input className={`${adminInput} mt-1`} value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="12:30" maxLength={10} />
        </label>
        <label className={label}>
          Category
          <input className={`${adminInput} mt-1`} value={category} onChange={(e) => setCategory(e.target.value)} list="knowledge-video-categories" maxLength={80} />
          <datalist id="knowledge-video-categories">
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>
        </label>
        <label className={label}>
          Access
          <select className={`${adminInput} mt-1`} value={minTier} onChange={(e) => setMinTier(e.target.value as Tier)}>
            <TierAccessOptions />
          </select>
        </label>
        <label className={label}>
          Sort
          <input className={`${adminInput} mt-1`} type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </label>
      </div>
      <label className={label}>
        Tags (comma separated)
        <input className={`${adminInput} mt-1`} value={tags} onChange={(e) => setTags(e.target.value)} maxLength={1000} />
      </label>
      <MultiPick title="Show on product synopses" options={products} value={productIds} onChange={setProductIds} empty="No active store products." />
      <MultiPick title="Embed on research topics" options={topics} value={topicIds} onChange={setTopicIds} empty="No research topics yet." />
      <MultiPick title="Embed in Classroom lessons" options={lessons} value={lessonIds} onChange={setLessonIds} empty="No Classroom lessons yet." />
      <Check checked={published} onChange={setPublished}>Published</Check>
      <Msg msg={msg} />
      <div className="flex flex-wrap items-center gap-2">
        <Submit busy={busy || progress !== null}>{initial?.id ? 'Save video' : 'Create video'}</Submit>
        {initial?.id && <KnowledgeDelete endpoint={`${API}/videos`} body={{ op: 'delete', id: initial.id }} confirmText="Delete this video? A stored file is removed from the server." after="/admin/vip/knowledge/videos" />}
      </div>
    </form>
  )
}
