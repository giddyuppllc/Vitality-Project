'use client'

import { useState } from 'react'
import { CheckCircle2, Loader2, MessageCircleQuestion, X } from 'lucide-react'

export interface MyQuestionView {
  id: string
  body: string
  status: 'OPEN' | 'ANSWERED' | 'HIDDEN'
}

const STATUS: Record<MyQuestionView['status'], string> = {
  OPEN: 'With the team',
  ANSWERED: 'Answered',
  HIDDEN: 'Not taken up',
}

/**
 * "Send a question ahead of the session" on an event card. Only the member
 * and the team see the questions (lib/vip/event-questions.ts); the form shows
 * while questions are open, the member's own list always.
 */
export function EventQuestions({ eventId, open, initial, max, maxChars }: { eventId: string; open: boolean; initial: MyQuestionView[]; max: number; maxChars: number }) {
  const [items, setItems] = useState(initial)
  const [show, setShow] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canAsk = open && items.length < max
  if (!open && items.length === 0) return null

  async function ask(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/vip/events/${eventId}/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: text }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (!res?.ok) {
      setError(d.error || 'Could not send — try again.')
      return
    }
    setItems((xs) => [...xs, d.question])
    setText('')
    setShow(false)
  }

  async function withdraw(id: string) {
    const res = await fetch(`/api/vip/events/${eventId}/questions`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: id }),
    }).catch(() => null)
    if (res?.ok) setItems((xs) => xs.filter((x) => x.id !== id))
  }

  return (
    <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3" data-testid="event-questions">
      {items.length > 0 && (
        <ul className="mb-2 space-y-2" aria-label="Your questions">
          {items.map((q) => (
            <li key={q.id} className="flex items-start gap-2 text-sm">
              {q.status === 'ANSWERED' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
              ) : (
                <MessageCircleQuestion className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block whitespace-pre-line text-white/80">{q.body}</span>
                <span className="block text-xs text-white/50">{STATUS[q.status]}</span>
              </span>
              {q.status === 'OPEN' && open && (
                <button type="button" onClick={() => withdraw(q.id)} className="vip-focus grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/50 hover:bg-white/[0.06] hover:text-white" aria-label="Withdraw this question">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAsk && !show && (
        <button type="button" onClick={() => setShow(true)} className="vip-focus inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-300 hover:text-brand-200">
          <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" /> {items.length ? 'Send another question' : 'Send a question ahead of time'}
        </button>
      )}
      {canAsk && show && (
        <form onSubmit={ask} className="space-y-2">
          <label className="block text-sm text-white/75">
            Your question — only you and the team see it
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
              minLength={5}
              maxLength={maxChars}
              rows={3}
              className="vip-focus mt-1.5 w-full rounded-xl border border-white/12 bg-white/[0.05] p-3 text-sm"
            />
          </label>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy || text.trim().length < 5} className="vip-focus inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold disabled:opacity-50">
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Send question
            </button>
            <button type="button" onClick={() => setShow(false)} className="vip-focus min-h-[40px] rounded-xl px-4 text-sm text-white/70 hover:bg-white/[0.06]">
              Cancel
            </button>
          </div>
        </form>
      )}
      {!open && items.length > 0 && <p className="text-xs text-white/50">Questions closed when the session started.</p>}
    </div>
  )
}
