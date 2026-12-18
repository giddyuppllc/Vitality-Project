'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import type { WholesaleStatus } from '@prisma/client'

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
      confirm: 'Reject this inquiry? No email is sent.',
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
      confirm: 'Suspend this account? They can no longer see wholesale prices or order. No email is sent.',
    },
  ],
  SUSPENDED: [
    {
      action: 'reinstate',
      label: 'Reinstate',
      tone: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25',
      confirm: 'Reinstate this account? They can order again. No email is sent.',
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
