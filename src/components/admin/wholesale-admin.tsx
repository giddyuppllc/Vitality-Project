'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import type { WholesaleStatus } from '@prisma/client'
import { INFO_REQUEST_ITEMS, type InfoRequestItemKey } from '@/lib/wholesale-shared'

const input =
  'w-full px-3 py-2 rounded-lg bg-dark-700 border border-white/10 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500'

type Action = 'approve' | 'reject' | 'suspend' | 'reinstate'

const ACTIONS_FOR: Record<WholesaleStatus, Array<{ action: Action; label: string; tone: string; confirm: string }>> = {
  PENDING: [
    {
      action: 'approve',
      label: 'Approve',
      tone: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25',
      confirm: 'Approve this wholesale account? They are emailed a link to the wholesale portal (and to set a password if they have none).',
    },
    {
      action: 'reject',
      label: 'Reject',
      tone: 'bg-red-500/10 border-red-500/30 text-red-300 hover:bg-red-500/20',
      confirm: 'Reject this inquiry? They are emailed that we can\'t open an account right now.',
    },
  ],
  INFO_REQUESTED: [
    {
      action: 'approve',
      label: 'Approve',
      tone: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25',
      confirm: 'Approve without waiting for their documents? They are emailed a link to the wholesale portal, and the upload link stops mattering.',
    },
    {
      action: 'reject',
      label: 'Reject',
      tone: 'bg-red-500/10 border-red-500/30 text-red-300 hover:bg-red-500/20',
      confirm: 'Reject this inquiry? They are emailed that we can\'t open an account right now.',
    },
  ],
  REJECTED: [
    {
      action: 'approve',
      label: 'Approve',
      tone: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25',
      confirm: 'Approve this wholesale account? They are emailed a link to the wholesale portal.',
    },
  ],
  APPROVED: [
    {
      action: 'suspend',
      label: 'Suspend ordering',
      tone: 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20',
      confirm: 'Suspend this account? They can no longer see wholesale prices or order, and are emailed that the account is on hold.',
    },
  ],
  SUSPENDED: [
    {
      action: 'reinstate',
      label: 'Reinstate',
      tone: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25',
      confirm: 'Reinstate this account? They can order again, and are emailed that the account is approved.',
    },
  ],
}

export function WholesaleAccountActions({
  id,
  status,
  adminNotes,
}: {
  id: string
  status: WholesaleStatus
  adminNotes: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [notes, setNotes] = useState(adminNotes)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function send(body: Record<string, unknown>, key: string) {
    setBusy(key)
    setMsg(null)
    try {
      const res = await fetch(`/api/admin/wholesale/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed')
      if (body.action === 'approve') {
        setMsg({
          ok: data.emailSent !== false,
          text: data.emailSent === false ? 'Approved, but the approval email failed to send.' : 'Approved — approval email sent.',
        })
      } else {
        setMsg({ ok: true, text: 'Saved.' })
      }
      router.refresh()
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="glass rounded-2xl p-6 space-y-5">
      <div>
        <h2 className="font-semibold mb-3">Status</h2>
        <div className="flex flex-wrap gap-2">
          {ACTIONS_FOR[status].map((a) => (
            <button
              key={a.action}
              type="button"
              disabled={!!busy}
              onClick={() => window.confirm(a.confirm) && send({ action: a.action }, a.action)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm font-medium transition-colors disabled:opacity-50 ${a.tone}`}
            >
              {busy === a.action && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {a.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="ws-admin-notes" className="block font-semibold mb-2">
          Admin notes
        </label>
        <textarea
          id="ws-admin-notes"
          rows={5}
          maxLength={10_000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Only admins see these."
          className={input}
        />
        <button
          type="button"
          disabled={!!busy || notes === adminNotes}
          onClick={() => send({ adminNotes: notes }, 'notes')}
          className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium disabled:opacity-40"
        >
          {busy === 'notes' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Save notes
        </button>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.text}</p>}
    </div>
  )
}

export function WholesaleMinimumForm({ initialCents, label }: { initialCents: number; label: string }) {
  const router = useRouter()
  const [value, setValue] = useState((initialCents / 100).toFixed(2))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const dollars = Number.parseFloat(value.replace(/[$,\s]/g, ''))
    if (!Number.isFinite(dollars) || dollars < 0) {
      setMsg({ ok: false, text: 'Enter a dollar amount.' })
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch('/api/admin/wholesale/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minOrderCents: Math.round(dollars * 100) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed')
      setMsg({ ok: true, text: 'Saved.' })
      router.refresh()
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="glass rounded-2xl p-4 w-full sm:w-auto">
      <label htmlFor="ws-min" className="block text-xs uppercase tracking-wider text-white/40 mb-2">
        Order minimum (now {label})
      </label>
      <div className="flex items-center gap-2">
        <span className="text-white/50">$</span>
        <input
          id="ws-min"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={`${input} w-32`}
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium disabled:opacity-40"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Save
        </button>
      </div>
      {msg && <p className={`text-xs mt-2 ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.text}</p>}
    </form>
  )
}

// ─── Request more information ─────────────────────────────────────────────

export function WholesaleInfoRequestForm({ id, status }: { id: string; status: WholesaleStatus }) {
  const router = useRouter()
  const [items, setItems] = useState<InfoRequestItemKey[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string; link?: string } | null>(null)

  const toggle = (k: InfoRequestItemKey) => setItems((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]))

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (items.length === 0 && !message.trim()) {
      setMsg({ ok: false, text: 'Pick at least one item or write a message.' })
      return
    }
    const again = status === 'INFO_REQUESTED'
    if (!window.confirm(again ? 'Send a new request? Their previous upload link stops working.' : 'Email this business asking for the information below?')) return
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/admin/wholesale/${id}/info-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, message }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed')
      setItems([])
      setMessage('')
      setMsg(
        data.emailSent
          ? { ok: true, text: 'Request sent — they have been emailed a secure upload link.' }
          : { ok: false, text: 'Request saved, but the email did not go out. Send them this link yourself:', link: data.uploadUrl },
      )
      router.refresh()
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={send} className="glass rounded-2xl p-6 space-y-4">
      <div>
        <h2 className="font-semibold">Request more information</h2>
        <p className="text-xs text-white/40 mt-1">
          They get an email with a secure link (works once, for 14 days) to upload documents and reply. The account shows
          “Info requested” until they answer, then returns to Pending.
        </p>
      </div>
      <fieldset className="space-y-2">
        <legend className="sr-only">What do you need?</legend>
        {INFO_REQUEST_ITEMS.map((i) => (
          <label key={i.key} className="flex items-center gap-2 text-sm text-white/80">
            <input
              type="checkbox"
              checked={items.includes(i.key)}
              onChange={() => toggle(i.key)}
              className="rounded border-white/20 bg-dark-700"
            />
            {i.label}
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor="ws-info-msg" className="block text-sm text-white/60 mb-1.5">
          Message to the business
        </label>
        <textarea
          id="ws-info-msg"
          rows={4}
          maxLength={4000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className={input}
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm font-medium transition-colors disabled:opacity-50 bg-sky-500/10 border-sky-500/30 text-sky-300 hover:bg-sky-500/20"
      >
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        {status === 'INFO_REQUESTED' ? 'Send a new request' : 'Send request'}
      </button>
      {msg && (
        <div className={`text-sm ${msg.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
          <p>{msg.text}</p>
          {msg.link && <p className="mt-1 font-mono text-xs break-all text-white/70 select-all">{msg.link}</p>}
        </div>
      )}
    </form>
  )
}

// ─── Custom quote ─────────────────────────────────────────────────────────

export interface QuoteRow {
  productId: string
  variantKey: string
  name: string
  size: string | null
  retail: number
  standard: number | null
  mode: 'standard' | 'custom' | 'off'
  price: number | null
}

type Mode = QuoteRow['mode']
const rowKey = (r: { productId: string; variantKey: string }) => `${r.productId}:${r.variantKey}`
const money = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function WholesaleQuoteEditor({
  id,
  status,
  rows,
  version,
  note: initialNote,
}: {
  id: string
  status: WholesaleStatus
  rows: QuoteRow[]
  version: string | null
  note: string
}) {
  const router = useRouter()
  const initial = useMemo(
    () => new Map(rows.map((r) => [rowKey(r), { mode: r.mode, price: r.price != null ? (r.price / 100).toFixed(2) : '' }])),
    [rows],
  )
  const [edits, setEdits] = useState(initial)
  const [note, setNote] = useState(initialNote)
  const [filter, setFilter] = useState('')
  const [onlyChanged, setOnlyChanged] = useState(false)
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const set = (k: string, patch: Partial<{ mode: Mode; price: string }>) =>
    setEdits((cur) => {
      const next = new Map(cur)
      next.set(k, { ...(cur.get(k) ?? { mode: 'standard', price: '' }), ...patch })
      return next
    })

  const counts = useMemo(() => {
    let custom = 0
    let off = 0
    for (const e of edits.values()) {
      if (e.mode === 'custom') custom++
      else if (e.mode === 'off') off++
    }
    return { custom, off }
  }, [edits])

  const dirty =
    note !== initialNote ||
    [...edits.entries()].some(([k, e]) => {
      const i = initial.get(k)
      return !i || i.mode !== e.mode || (e.mode === 'custom' && i.price !== e.price)
    })

  const q = filter.trim().toLowerCase()
  const visible = rows.filter((r) => {
    const e = edits.get(rowKey(r))
    if (onlyChanged && e?.mode === 'standard') return false
    return !q || r.name.toLowerCase().includes(q) || (r.size ?? '').toLowerCase().includes(q)
  })

  async function save() {
    setMsg(null)
    const lines: Array<{ productId: string; variantKey: string; mode: 'custom' | 'off'; price?: number }> = []
    for (const r of rows) {
      const e = edits.get(rowKey(r))
      if (!e || e.mode === 'standard') continue
      if (e.mode === 'off') {
        lines.push({ productId: r.productId, variantKey: r.variantKey, mode: 'off' })
        continue
      }
      const dollars = Number.parseFloat(e.price.replace(/[$,\s]/g, ''))
      if (!Number.isFinite(dollars) || dollars <= 0) {
        setMsg({ ok: false, text: `Enter a price above $0 for ${r.name}${r.size ? ` — ${r.size}` : ''}, or set it back to standard.` })
        return
      }
      lines.push({ productId: r.productId, variantKey: r.variantKey, mode: 'custom', price: Math.round(dollars * 100) })
    }
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/wholesale/${id}/pricing`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version, note, lines, notify: status === 'APPROVED' && notify }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed')
      setMsg({
        ok: data.emailSent !== false,
        text:
          data.emailSent === true
            ? 'Pricing saved — they have been emailed that it is ready.'
            : data.emailSent === false
              ? 'Pricing saved, but the email did not go out.'
              : 'Pricing saved.',
      })
      router.refresh()
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="glass rounded-2xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-semibold">Quoted pricing</h2>
          <p className="text-xs text-white/40 mt-1 max-w-xl">
            What this business pays per size. <strong className="text-white/60">Standard</strong> uses the wholesale price
            from the pricing grid; <strong className="text-white/60">Custom</strong> sets their own price;{' '}
            <strong className="text-white/60">Not offered</strong> hides the size from them. Orders are charged these
            prices on the server.
          </p>
        </div>
        <p className="text-sm text-white/60">
          {counts.custom} custom · {counts.off} not offered
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-3">
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter products"
          aria-label="Filter products"
          className={`${input} w-60`}
        />
        <label className="flex items-center gap-2 text-sm text-white/60">
          <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
          Only custom / not offered
        </label>
        <button
          type="button"
          onClick={() => setEdits(new Map(rows.map((r) => [rowKey(r), { mode: 'standard' as Mode, price: '' }])))}
          className="ml-auto text-xs uppercase tracking-wider text-white/40 hover:text-white"
        >
          Set all to standard
        </button>
      </div>

      <div className="max-h-[560px] overflow-auto rounded-xl border border-white/5">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-dark-800">
            <tr className="text-left text-xs uppercase tracking-wider text-white/40">
              <th className="px-3 py-2 font-medium">Product</th>
              <th className="px-3 py-2 font-medium text-right">Retail</th>
              <th className="px-3 py-2 font-medium text-right">Standard wholesale</th>
              <th className="px-3 py-2 font-medium">Their price</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {visible.map((r) => {
              const k = rowKey(r)
              const e = edits.get(k) ?? { mode: 'standard' as Mode, price: '' }
              return (
                <tr key={k} className={e.mode === 'standard' ? '' : 'bg-brand-500/[0.04]'}>
                  <td className="px-3 py-2">
                    {r.name}
                    {r.size && <span className="text-white/40"> — {r.size}</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-white/50">{money(r.retail)}</td>
                  <td className="px-3 py-2 text-right font-mono text-white/70">
                    {r.standard != null ? money(r.standard) : <span className="text-white/30">not set</span>}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={e.mode}
                        onChange={(ev) => {
                          const mode = ev.target.value as Mode
                          set(k, { mode, price: mode === 'custom' && !e.price && r.standard != null ? (r.standard / 100).toFixed(2) : e.price })
                        }}
                        aria-label={`Pricing for ${r.name}${r.size ? ` ${r.size}` : ''}`}
                        className="bg-dark-700 border border-white/10 rounded-lg text-sm px-2 py-1.5"
                      >
                        <option value="standard">{r.standard != null ? 'Standard' : 'Standard (not offered)'}</option>
                        <option value="custom">Custom</option>
                        <option value="off">Not offered</option>
                      </select>
                      {e.mode === 'custom' && (
                        <span className="flex items-center gap-1">
                          <span className="text-white/40">$</span>
                          <input
                            inputMode="decimal"
                            value={e.price}
                            onChange={(ev) => set(k, { price: ev.target.value })}
                            aria-label={`Custom price for ${r.name}${r.size ? ` ${r.size}` : ''}`}
                            className="w-28 bg-dark-700 border border-white/10 rounded-lg text-sm px-2 py-1.5 font-mono"
                          />
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {visible.length === 0 && <p className="px-3 py-6 text-center text-sm text-white/40">No products match.</p>}
      </div>

      <div className="mt-4">
        <label htmlFor="ws-quote-note" className="block text-sm text-white/60 mb-1.5">
          Note shown to the business with their prices (optional)
        </label>
        <textarea
          id="ws-quote-note"
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={input}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={busy || !dirty}
          onClick={save}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium disabled:opacity-40"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Save pricing
        </button>
        {status === 'APPROVED' ? (
          <label className="flex items-center gap-2 text-sm text-white/60">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            Email them that their pricing is ready
          </label>
        ) : (
          <p className="text-xs text-white/40">Not approved yet — no email is sent. These prices apply once approved.</p>
        )}
      </div>
      {msg && <p className={`text-sm mt-3 ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.text}</p>}
    </div>
  )
}
