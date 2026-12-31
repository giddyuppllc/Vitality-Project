'use client'

import { useEffect, useMemo, useState } from 'react'
import { Mail, RotateCcw, Save, Send } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'
import { cleanSlots, type EmailCopyDef, type EmailSlots } from '@/lib/email-copy-defs'

const inputCls =
  'w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-brand-400'
const btn = 'min-h-[40px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40'
const quiet = `${btn} bg-white/[0.06] hover:bg-white/10 text-white/80`

type Row = { id: string; slots: EmailSlots; edited: string[] }

/**
 * /admin/emails — pick an email on the left, edit its wording, see the real
 * template rendered with labelled field names, send yourself a test.
 */
export function EmailCopyEditor({ defs, initial, adminEmail }: { defs: EmailCopyDef[]; initial: Row[]; adminEmail: string | null }) {
  const [rows, setRows] = useState(initial)
  const [currentId, setCurrentId] = useState(defs[0]?.id ?? '')
  const groups = [...new Set(defs.map((d) => d.group))]
  const def = defs.find((d) => d.id === currentId)
  const row = rows.find((r) => r.id === currentId)
  const onSaved = (id: string, slots: EmailSlots, edited: string[]) => setRows((rs) => rs.map((r) => (r.id === id ? { id, slots, edited } : r)))

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5">
      <nav className="glass rounded-2xl p-3 space-y-4 lg:sticky lg:top-4 self-start" aria-label="Emails">
        {groups.map((g) => (
          <div key={g}>
            <p className="px-2 text-[11px] uppercase tracking-wider text-white/35 mb-1">{g}</p>
            {defs.filter((d) => d.group === g).map((d) => {
              const edited = (rows.find((r) => r.id === d.id)?.edited.length ?? 0) > 0
              return (
                <button key={d.id} type="button" onClick={() => setCurrentId(d.id)} aria-current={d.id === currentId}
                  className={`w-full text-left px-2 py-1.5 rounded-lg text-sm flex items-center justify-between gap-2 ${d.id === currentId ? 'bg-brand-500/20 text-white' : 'text-white/65 hover:bg-white/5'}`}>
                  <span>{d.label}</span>
                  {edited && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-brand-500/25 text-brand-100">Edited</span>}
                </button>
              )
            })}
          </div>
        ))}
      </nav>
      {def && row && <OneEmail key={def.id} def={def} row={row} adminEmail={adminEmail} onSaved={onSaved} />}
    </div>
  )
}

function OneEmail({ def, row, adminEmail, onSaved }: { def: EmailCopyDef; row: Row; adminEmail: string | null; onSaved: (id: string, s: EmailSlots, e: string[]) => void }) {
  const [saved, setSaved] = useState(row.slots)
  const [d, setD] = useState(row.slots)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null)
  const [previewErr, setPreviewErr] = useState<string | null>(null)
  const dirty = JSON.stringify(d) !== JSON.stringify(saved)
  const edited = def.slots.filter((s) => saved[s.key] !== s.default).map((s) => s.key)
  const check = useMemo(() => cleanSlots(def, d), [def, d])

  // Live preview of the draft (debounced), rendered by the real template.
  useEffect(() => {
    if (!check.ok) {
      setPreviewErr(check.error)
      return
    }
    setPreviewErr(null)
    let stop = false
    const t = setTimeout(async () => {
      const r = await adminFetch<{ subject: string; html: string }>(`/api/admin/emails/${encodeURIComponent(def.id)}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slots: d }),
      })
      if (stop) return
      if (r.ok) setPreview(r.data)
      else setPreviewErr(r.error)
    }, 350)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [def.id, d, check])

  const after = (slots: EmailSlots) => {
    setSaved(slots)
    setD(slots)
    onSaved(def.id, slots, def.slots.filter((s) => slots[s.key] !== s.default).map((s) => s.key))
  }
  const save = async () => {
    setBusy(true)
    setMsg(null)
    const r = await adminFetch<{ slots: EmailSlots }>(`/api/admin/emails/${encodeURIComponent(def.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slots: d }),
    })
    setBusy(false)
    if (!r.ok) return setMsg({ kind: 'err', text: r.error })
    after(r.data.slots)
    setMsg({ kind: 'ok', text: 'Saved — the next email sent uses this wording.' })
  }
  const reset = async () => {
    if (!confirm(`Put “${def.label}” back to its original wording?`)) return
    setBusy(true)
    setMsg(null)
    const r = await adminFetch<{ slots: EmailSlots }>(`/api/admin/emails/${encodeURIComponent(def.id)}`, { method: 'DELETE' })
    setBusy(false)
    if (!r.ok) return setMsg({ kind: 'err', text: r.error })
    after(r.data.slots)
    setMsg({ kind: 'ok', text: 'Back to the original wording.' })
  }
  const test = async () => {
    setBusy(true)
    setMsg(null)
    const r = await adminFetch<{ to: string }>(`/api/admin/emails/${encodeURIComponent(def.id)}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slots: d }),
    })
    setBusy(false)
    setMsg(r.ok ? { kind: 'ok', text: `Test sent to ${r.data.to}.` } : { kind: 'err', text: r.error })
  }

  return (
    <div className="space-y-4 min-w-0">
      <div className="glass rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2"><Mail className="w-5 h-5 text-brand-400" /> {def.label}</h2>
          <p className="text-xs text-white/45 mt-1">{def.when}</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs text-white/55 leading-relaxed" data-testid="merge-fields">
          <p className="font-medium text-white/70 mb-1">Merge fields you can use</p>
          <ul className="space-y-0.5">
            {def.fields.map((f) => (
              <li key={f.name}><code className="text-brand-200">{`{{${f.name}}}`}</code> — {f.means}</li>
            ))}
          </ul>
          <p className="mt-2 text-white/35">Write **bold** for emphasis; a blank line starts a new paragraph. The Zelle box, order details, links and the Research Use Only footer are added automatically and can&apos;t be changed here.</p>
        </div>
        <div className="space-y-3">
          {def.slots.map((s) => (
            <label key={s.key} className="block">
              <span className="flex items-center justify-between text-xs font-medium text-white/60 mb-1">
                <span>{s.label}{s.optional ? <span className="text-white/30"> · optional</span> : null}</span>
                {d[s.key] !== s.default && (
                  <button type="button" className="text-[11px] text-white/40 hover:text-white" onClick={() => setD((x) => ({ ...x, [s.key]: s.default }))}>Use original</button>
                )}
              </span>
              {s.kind === 'line' ? (
                <input className={inputCls} value={d[s.key] ?? ''} maxLength={200} onChange={(e) => setD((x) => ({ ...x, [s.key]: e.target.value }))} />
              ) : (
                <textarea className={`${inputCls} min-h-[90px]`} value={d[s.key] ?? ''} maxLength={2000} onChange={(e) => setD((x) => ({ ...x, [s.key]: e.target.value }))} />
              )}
            </label>
          ))}
        </div>
        {msg && (
          <div role={msg.kind === 'err' ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-sm ${msg.kind === 'err' ? 'bg-red-500/10 text-red-300 border border-red-500/30' : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'}`}>
            {msg.text}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${btn} bg-brand-500 hover:bg-brand-400 text-white`} disabled={!dirty || busy || !check.ok} onClick={save}>
            <Save className="w-4 h-4" /> {busy ? 'Working…' : 'Save'}
          </button>
          {dirty && <button type="button" className={quiet} disabled={busy} onClick={() => setD(saved)}>Undo changes</button>}
          {edited.length > 0 && <button type="button" className={quiet} disabled={busy} onClick={reset}><RotateCcw className="w-4 h-4" /> Reset to original</button>}
          <button type="button" className={quiet} disabled={busy || !check.ok || !adminEmail} onClick={test} title={adminEmail ? `Sends to ${adminEmail}` : 'Your account has no email address'}>
            <Send className="w-4 h-4" /> Send test to me
          </button>
        </div>
      </div>
      <div className="glass rounded-2xl p-4 space-y-2">
        <p className="text-xs text-white/45">Preview — the real email, with each value shown as its [field name]. Amounts show as $0.00.</p>
        {previewErr && <p role="alert" className="text-sm text-red-300">{previewErr}</p>}
        {preview && (
          <>
            <p className="text-sm"><span className="text-white/40">Subject:</span> <span data-testid="preview-subject">{preview.subject}</span></p>
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="w-full h-[640px] rounded-xl bg-white border border-white/10" />
          </>
        )}
      </div>
    </div>
  )
}
