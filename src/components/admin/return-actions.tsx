'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'
import { buttonCls, inputCls } from '@/components/admin/list-kit'

type Action = 'approve' | 'reject' | 'receive' | 'refunded' | 'close'

const BUTTONS: Record<string, Array<{ action: Action; label: string; tone: string }>> = {
  REQUESTED: [
    { action: 'approve', label: 'Approve return', tone: 'text-emerald-300' },
    { action: 'reject', label: 'Reject', tone: 'text-red-300' },
  ],
  APPROVED: [
    { action: 'receive', label: 'Mark received', tone: 'text-brand-300' },
    { action: 'reject', label: 'Reject', tone: 'text-red-300' },
    { action: 'close', label: 'Close', tone: 'text-white/60' },
  ],
  RECEIVED: [
    { action: 'refunded', label: 'Mark refunded', tone: 'text-emerald-300' },
    { action: 'close', label: 'Close without refund', tone: 'text-white/60' },
  ],
  REFUNDED: [{ action: 'close', label: 'Close', tone: 'text-white/60' }],
}

const EMAILS: Partial<Record<Action, string>> = {
  approve: 'The customer is emailed that the return is approved (with your note).',
  reject: 'The customer is emailed that the return wasn’t approved (with your note).',
  receive: 'The customer is emailed that the package arrived.',
}

export function ReturnActions({ id, status, adminNote }: { id: string; status: string; adminNote: string | null }) {
  const router = useRouter()
  const [note, setNote] = useState(adminNote ?? '')
  const [restock, setRestock] = useState(true)
  const [busy, setBusy] = useState<Action | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const buttons = BUTTONS[status] ?? []

  if (buttons.length === 0) return <p className="text-sm text-white/40">This return is finished — no further steps.</p>

  const go = async (action: Action) => {
    if (action === 'reject' && !confirm('Reject this return request? The customer will be emailed.')) return
    setBusy(action)
    setErr(null)
    const r = await adminFetch(`/api/admin/returns/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, adminNote: note, ...(action === 'receive' ? { restock } : {}) }),
    })
    setBusy(null)
    if (!r.ok) return setErr(r.error)
    router.refresh()
  }

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="ret-note" className="block text-sm text-white/60 mb-1.5">Note to the customer (included in the email)</label>
        <textarea
          id="ret-note"
          rows={3}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. where to send it, or why it can’t be accepted"
          className={`${inputCls} w-full resize-y`}
        />
      </div>
      {status === 'APPROVED' ? (
        <label className="flex items-start gap-2 text-sm cursor-pointer">
          <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} className="w-4 h-4 mt-0.5 accent-brand-500" />
          <span>
            Put the returned units back in stock when marking received
            <span className="block text-xs text-white/40">Untick if the items can&apos;t be resold (damaged, opened).</span>
          </span>
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {buttons.map((b) => (
          <button key={b.action} type="button" disabled={busy !== null} onClick={() => go(b.action)} className={`${buttonCls} ${b.tone} disabled:opacity-50`}>
            {busy === b.action ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {b.label}
          </button>
        ))}
      </div>
      <ul className="text-xs text-white/35 space-y-0.5">
        {buttons.map((b) => (EMAILS[b.action] ? <li key={b.action}>{b.label}: {EMAILS[b.action]}</li> : null))}
      </ul>
      {err ? <p role="alert" className="text-sm text-red-400">{err}</p> : null}
    </div>
  )
}
