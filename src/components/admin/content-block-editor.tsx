'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, ExternalLink, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'
import { ImageUpload } from '@/components/admin/image-upload'
import type { ContentBlock, ContentCard, ContentField, ContentMenuItem, ContentQA, ContentSection, ContentValues } from '@/lib/site-content-defs'

const inputCls =
  'w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-brand-400'
const btn = 'min-h-[40px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40'
const iconBtn = 'w-8 h-8 rounded-lg inline-flex items-center justify-center bg-white/[0.05] hover:bg-white/10 text-white/60 disabled:opacity-30'

function move<T>(xs: T[], i: number, d: -1 | 1): T[] {
  const j = i + d
  if (j < 0 || j >= xs.length) return xs
  const out = [...xs]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}

function RowTools({ i, n, onMove, onRemove, label }: { i: number; n: number; onMove: (d: -1 | 1) => void; onRemove: () => void; label: string }) {
  return (
    <div className="flex gap-1 shrink-0">
      <button type="button" className={iconBtn} disabled={i === 0} onClick={() => onMove(-1)} aria-label={`Move ${label} up`}><ArrowUp className="w-3.5 h-3.5" /></button>
      <button type="button" className={iconBtn} disabled={i === n - 1} onClick={() => onMove(1)} aria-label={`Move ${label} down`}><ArrowDown className="w-3.5 h-3.5" /></button>
      <button type="button" className={iconBtn} onClick={onRemove} aria-label={`Remove ${label}`}><Trash2 className="w-3.5 h-3.5" /></button>
    </div>
  )
}

function FieldInput({
  field,
  value,
  onChange,
  optionLabels,
}: {
  field: ContentField
  value: ContentValues[string]
  onChange: (v: ContentValues[string]) => void
  optionLabels?: Record<string, string>
}) {
  const id = `cf-${field.key}`
  switch (field.kind) {
    case 'text':
    case 'link':
      return (
        <input id={id} className={inputCls} value={(value as string) ?? ''} maxLength={field.kind === 'text' ? field.max : 300}
          onChange={(e) => onChange(e.target.value)} placeholder={field.kind === 'link' ? '/page or https://…' : undefined} />
      )
    case 'textarea':
      return <textarea id={id} className={`${inputCls} min-h-[90px]`} value={(value as string) ?? ''} maxLength={field.max} onChange={(e) => onChange(e.target.value)} />
    case 'image':
      return <ImageUpload label={field.label} value={(value as string) || null} onChange={(url) => onChange(url ?? '')} />
    case 'select':
      return (
        <select id={id} className={inputCls} value={value as string} onChange={(e) => onChange(e.target.value)}>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>{optionLabels?.[o.value] ? `${o.label} · ${optionLabels[o.value]}` : o.label}</option>
          ))}
        </select>
      )
    case 'list': {
      const items = (value as string[]) ?? []
      return (
        <div className="space-y-2">
          {items.map((it, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input className={inputCls} value={it} maxLength={field.itemMax} aria-label={`${field.label} ${i + 1}`}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
              <RowTools i={i} n={items.length} label={`item ${i + 1}`} onMove={(d) => onChange(move(items, i, d))} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
            </div>
          ))}
          {items.length < field.maxItems && (
            <button type="button" className={`${btn} bg-white/[0.05] hover:bg-white/10 text-white/70`} onClick={() => onChange([...items, ''])}>
              <Plus className="w-4 h-4" /> Add item
            </button>
          )}
        </div>
      )
    }
    case 'qa': {
      const items = (value as ContentQA[]) ?? []
      const set = (i: number, patch: Partial<ContentQA>) => onChange(items.map((c, j) => (j === i ? { ...c, ...patch } : c)))
      return (
        <div className="space-y-3">
          {items.map((c, i) => (
            <div key={i} className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-white/40">Question {i + 1}</span>
                <RowTools i={i} n={items.length} label={`question ${i + 1}`} onMove={(d) => onChange(move(items, i, d))} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
              </div>
              <input className={inputCls} value={c.group} maxLength={60} placeholder="Group heading, e.g. Payment" aria-label={`Question ${i + 1} group`} onChange={(e) => set(i, { group: e.target.value })} />
              <input className={inputCls} value={c.q} maxLength={field.qMax} placeholder="Question" aria-label={`Question ${i + 1}`} onChange={(e) => set(i, { q: e.target.value })} />
              <textarea className={`${inputCls} min-h-[80px]`} value={c.a} maxLength={field.aMax} placeholder="Answer" aria-label={`Answer ${i + 1}`} onChange={(e) => set(i, { a: e.target.value })} />
            </div>
          ))}
          {items.length < field.maxItems && (
            <button type="button" className={`${btn} bg-white/[0.05] hover:bg-white/10 text-white/70`}
              onClick={() => onChange([...items, { group: items[items.length - 1]?.group ?? '', q: '', a: '' }])}>
              <Plus className="w-4 h-4" /> Add question
            </button>
          )}
        </div>
      )
    }
    case 'menu': {
      const items = (value as ContentMenuItem[]) ?? []
      const set = (i: number, patch: Partial<ContentMenuItem>) => onChange(items.map((c, j) => (j === i ? { ...c, ...patch } : c)))
      return (
        <div className="space-y-2">
          <div className="hidden sm:grid grid-cols-[1fr_1fr_0.7fr_auto] gap-2 text-[11px] text-white/35 px-1">
            <span>Label</span><span>Goes to</span><span>Dropdown / column</span><span />
          </div>
          {items.map((c, i) => (
            <div key={i} className={`rounded-xl border border-white/10 p-2 ${c.hidden ? 'bg-white/[0.01] opacity-60' : 'bg-white/[0.02]'}`}>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_0.7fr_auto] gap-2 items-center">
                <input className={inputCls} value={c.label} maxLength={40} placeholder="Label" aria-label={`Link ${i + 1} label`} onChange={(e) => set(i, { label: e.target.value })} />
                <input className={inputCls} value={c.href} maxLength={300} placeholder="/page, https://… or @categories" aria-label={`Link ${i + 1} target`} onChange={(e) => set(i, { href: e.target.value })} />
                <input className={inputCls} value={c.group} maxLength={30} placeholder="(none)" aria-label={`Link ${i + 1} group`} onChange={(e) => set(i, { group: e.target.value })} />
                <RowTools i={i} n={items.length} label={`link ${i + 1}`} onMove={(d) => onChange(move(items, i, d))} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
              </div>
              <div className="flex gap-4 mt-2 px-1 text-xs text-white/55">
                <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={!c.hidden} onChange={(e) => set(i, { hidden: !e.target.checked })} /> Shown</label>
                {field.withAccent && (
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={!!c.accent} onChange={(e) => set(i, { accent: e.target.checked })} /> Highlighted</label>
                )}
              </div>
            </div>
          ))}
          {items.length < field.maxItems && (
            <button type="button" className={`${btn} bg-white/[0.05] hover:bg-white/10 text-white/70`} onClick={() => onChange([...items, { label: '', href: '', group: '' }])}>
              <Plus className="w-4 h-4" /> Add link
            </button>
          )}
        </div>
      )
    }
    case 'sections': {
      const items = (value as ContentSection[]) ?? []
      const set = (i: number, patch: Partial<ContentSection>) => onChange(items.map((c, j) => (j === i ? { ...c, ...patch } : c)))
      return (
        <div className="space-y-3">
          {items.map((c, i) => (
            <div key={i} className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-white/40">Section {i + 1}</span>
                <RowTools i={i} n={items.length} label={`section ${i + 1}`} onMove={(d) => onChange(move(items, i, d))} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
              </div>
              <input className={inputCls} value={c.heading} maxLength={field.headingMax} placeholder="Heading" aria-label={`Section ${i + 1} heading`} onChange={(e) => set(i, { heading: e.target.value })} />
              <textarea className={`${inputCls} min-h-[140px]`} value={c.body} maxLength={field.bodyMax} placeholder="Text" aria-label={`Section ${i + 1} text`} onChange={(e) => set(i, { body: e.target.value })} />
            </div>
          ))}
          {items.length < field.maxItems && (
            <button type="button" className={`${btn} bg-white/[0.05] hover:bg-white/10 text-white/70`} onClick={() => onChange([...items, { heading: '', body: '' }])}>
              <Plus className="w-4 h-4" /> Add section
            </button>
          )}
        </div>
      )
    }
    case 'cards': {
      const items = (value as ContentCard[]) ?? []
      const set = (i: number, patch: Partial<ContentCard>) => onChange(items.map((c, j) => (j === i ? { ...c, ...patch } : c)))
      return (
        <div className="space-y-3">
          {items.map((c, i) => (
            <div key={i} className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-white/40">Card {i + 1}</span>
                <RowTools i={i} n={items.length} label={`card ${i + 1}`} onMove={(d) => onChange(move(items, i, d))} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
              </div>
              <input className={inputCls} value={c.title} maxLength={field.titleMax} placeholder="Title" aria-label={`Card ${i + 1} title`} onChange={(e) => set(i, { title: e.target.value })} />
              <textarea className={`${inputCls} min-h-[60px]`} value={c.desc} maxLength={field.descMax} placeholder="Text" aria-label={`Card ${i + 1} text`} onChange={(e) => set(i, { desc: e.target.value })} />
              {field.withHref && (
                <input className={inputCls} value={c.href ?? ''} placeholder="Link: /page or https://…" aria-label={`Card ${i + 1} link`} onChange={(e) => set(i, { href: e.target.value })} />
              )}
              {field.withImage && <ImageUpload label="Photo" value={c.image || null} onChange={(url) => set(i, { image: url ?? '' })} />}
            </div>
          ))}
          {items.length < field.maxItems && (
            <button type="button" className={`${btn} bg-white/[0.05] hover:bg-white/10 text-white/70`}
              onClick={() => onChange([...items, { title: '', desc: '', ...(field.withHref ? { href: '' } : {}), ...(field.withImage ? { image: '' } : {}) }])}>
              <Plus className="w-4 h-4" /> Add card
            </button>
          )}
        </div>
      )
    }
  }
}

/**
 * Editor for one page-copy block (lib/site-content-defs.ts). Saves to
 * PUT /api/admin/content/[id]; "Use the original copy" resets the block.
 */
export function ContentBlockEditor({
  block,
  initial,
  initialEdited,
  optionLabels,
}: {
  block: ContentBlock
  initial: ContentValues
  initialEdited: string[]
  optionLabels?: Record<string, string>
}) {
  const [saved, setSaved] = useState(initial)
  const [d, setD] = useState(initial)
  const [edited, setEdited] = useState(initialEdited)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const dirty = JSON.stringify(d) !== JSON.stringify(saved)

  const apply = (values: ContentValues) => {
    setSaved(values)
    setD(values)
    setEdited(block.fields.map((f) => f.key).filter((k) => JSON.stringify(values[k]) !== JSON.stringify(block.defaults[k])))
  }
  const save = async () => {
    setBusy(true)
    setMsg(null)
    const r = await adminFetch<{ values: ContentValues }>(`/api/admin/content/${encodeURIComponent(block.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: d }),
    })
    setBusy(false)
    if (!r.ok) return setMsg({ kind: 'err', text: r.error })
    apply(r.data.values)
    setMsg({ kind: 'ok', text: 'Saved — live on the store now.' })
  }
  const reset = async () => {
    if (!confirm(`Put “${block.title}” back to the original copy? Your edits to it are removed.`)) return
    setBusy(true)
    setMsg(null)
    const r = await adminFetch<{ values: ContentValues }>(`/api/admin/content/${encodeURIComponent(block.id)}`, { method: 'DELETE' })
    setBusy(false)
    if (!r.ok) return setMsg({ kind: 'err', text: r.error })
    apply(r.data.values)
    setMsg({ kind: 'ok', text: 'Back to the original copy.' })
  }

  return (
    <section className="glass rounded-2xl p-5 space-y-4" data-testid={`content-block-${block.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-white">{block.title}</h3>
          <p className="text-xs text-white/45 mt-0.5 max-w-2xl">{block.description}</p>
        </div>
        <div className="flex items-center gap-2">
          {edited.length > 0 && <span className="text-[11px] px-2 py-1 rounded-full bg-brand-500/15 text-brand-200">Edited</span>}
          <a href={block.path} target="_blank" rel="noreferrer" className="text-xs text-white/50 hover:text-white inline-flex items-center gap-1">
            View <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
      {block.tokens && (
        <p className="text-[11px] text-white/35 leading-relaxed">
          Fill-ins you can type into any text:{' '}
          {block.tokens.map((t, i) => (
            <span key={t.token}>{i > 0 && ' · '}<code className="text-brand-200">{t.token}</code> = {t.means}</span>
          ))}
        </p>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {block.fields.map((f) => {
          const wide = f.kind === 'list' || f.kind === 'cards' || f.kind === 'textarea' || f.kind === 'qa' || f.kind === 'sections' || f.kind === 'menu'
          return (
            <div key={f.key} className={wide ? 'lg:col-span-2' : ''}>
              {f.kind !== 'image' && (
                <label htmlFor={`cf-${f.key}`} className="block text-xs font-medium text-white/60 mb-1">{f.label}</label>
              )}
              <FieldInput field={f} value={d[f.key]} optionLabels={optionLabels} onChange={(v) => setD((x) => ({ ...x, [f.key]: v }))} />
              {f.hint && <span className="block text-[11px] text-white/35 mt-1">{f.hint}</span>}
            </div>
          )
        })}
      </div>
      {msg && (
        <div role={msg.kind === 'err' ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-sm ${msg.kind === 'err' ? 'bg-red-500/10 text-red-300 border border-red-500/30' : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'}`}>
          {msg.text}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`${btn} bg-brand-500 hover:bg-brand-400 text-white`} disabled={!dirty || busy} onClick={save}>
          <Save className="w-4 h-4" /> {busy ? 'Saving…' : 'Save'}
        </button>
        {dirty && (
          <button type="button" className={`${btn} bg-white/[0.06] hover:bg-white/10 text-white/80`} disabled={busy} onClick={() => setD(saved)}>
            Undo changes
          </button>
        )}
        {edited.length > 0 && (
          <button type="button" className={`${btn} bg-white/[0.06] hover:bg-white/10 text-white/80`} disabled={busy} onClick={reset}>
            <RotateCcw className="w-4 h-4" /> Use the original copy
          </button>
        )}
      </div>
    </section>
  )
}

/** Several blocks, grouped under their page heading. */
export function ContentBlocksList({
  blocks,
  data,
  optionLabels,
}: {
  blocks: ContentBlock[]
  data: Array<{ id: string; values: ContentValues; edited: string[] }>
  optionLabels?: Record<string, string>
}) {
  const byId = new Map(data.map((x) => [x.id, x]))
  const pages = [...new Set(blocks.map((b) => b.page))]
  return (
    <div className="space-y-8">
      {pages.map((page) => (
        <div key={page} className="space-y-4">
          {pages.length > 1 && <h2 className="text-lg font-bold">{page}</h2>}
          {blocks.filter((b) => b.page === page).map((b) => {
            const row = byId.get(b.id)
            return <ContentBlockEditor key={b.id} block={b} initial={row?.values ?? b.defaults} initialEdited={row?.edited ?? []} optionLabels={optionLabels} />
          })}
        </div>
      ))}
    </div>
  )
}
