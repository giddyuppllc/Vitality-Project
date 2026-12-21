'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Undo2, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

const REASONS: Array<[string, string]> = [
  ['DAMAGED', 'Arrived damaged'],
  ['WRONG_ITEM', 'Wrong item sent'],
  ['MISSING_ITEM', 'Item missing from the package'],
  ['NOT_AS_DESCRIBED', 'Not as described'],
  ['NO_LONGER_NEEDED', 'No longer needed'],
  ['OTHER', 'Something else'],
]

type Line = { id: string; name: string; max: number }

export function ReturnRequestForm({ orderId, lines, windowDays }: { orderId: string; lines: Line[]; windowDays: number }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [qty, setQty] = useState<Record<string, number>>({})
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  if (done) {
    return (
      <div className="glass rounded-2xl p-6" role="status">
        <p className="font-semibold">Return request sent</p>
        <p className="text-sm text-white/55 mt-1">We&apos;ll review it and email you with the next step.</p>
      </div>
    )
  }

  if (!open) {
    return (
      <div className="glass rounded-2xl p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold flex items-center gap-2"><Undo2 className="w-4 h-4 text-brand-400" /> Need to return something?</p>
          <p className="text-sm text-white/50 mt-1">Returns can be requested within {windowDays} days of your order.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Request a return</Button>
      </div>
    )
  }

  const chosen = Object.entries(qty).filter(([, q]) => q > 0)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    if (!chosen.length) return setErr('Choose at least one item and how many.')
    if (!reason) return setErr('Choose a reason.')
    setBusy(true)
    try {
      const res = await fetch('/api/account/returns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, reason, note, items: chosen.map(([orderItemId, quantity]) => ({ orderItemId, quantity })) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) return setErr(body?.error ?? 'Could not send the request.')
      setDone(true)
      router.refresh()
    } catch {
      setErr('Network error — try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="glass rounded-2xl p-6 space-y-5" aria-labelledby="ret-h">
      <h2 id="ret-h" className="font-semibold flex items-center gap-2"><Undo2 className="w-4 h-4 text-brand-400" /> Request a return</h2>
      <fieldset className="space-y-2">
        <legend className="text-sm text-white/60 mb-2">Which items, and how many?</legend>
        {lines.map((l) => (
          <div key={l.id} className="flex items-center justify-between gap-3 text-sm">
            <label htmlFor={`rq-${l.id}`} className="flex-1">{l.name}</label>
            <select
              id={`rq-${l.id}`}
              value={qty[l.id] ?? 0}
              onChange={(e) => setQty({ ...qty, [l.id]: Number(e.target.value) })}
              className="bg-dark-700 border border-white/10 rounded-lg px-2 py-1.5 text-sm"
            >
              {Array.from({ length: l.max + 1 }, (_, n) => (
                <option key={n} value={n}>{n === 0 ? 'None' : n}</option>
              ))}
            </select>
          </div>
        ))}
      </fieldset>
      <div>
        <label htmlFor="rq-reason" className="block text-sm text-white/60 mb-1.5">Reason</label>
        <select id="rq-reason" required value={reason} onChange={(e) => setReason(e.target.value)} className="w-full bg-dark-700 border border-white/10 rounded-xl px-3 py-2.5 text-sm">
          <option value="" disabled>Choose a reason</option>
          {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="rq-note" className="block text-sm text-white/60 mb-1.5">Details {reason === 'OTHER' ? '' : '(optional)'}</label>
        <textarea
          id="rq-note"
          rows={3}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What happened? Photos can be sent by replying to our email."
          className="w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white text-sm placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
        />
      </div>
      {err ? <p role="alert" className="text-sm text-red-400">{err}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Send request
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  )
}
