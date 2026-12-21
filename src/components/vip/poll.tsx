'use client'

import { useState } from 'react'
import { CheckCircle2, Loader2, Vote } from 'lucide-react'
import type { PollView } from '@/lib/vip/polls'
import { cn } from '@/lib/utils'

function closesLabel(p: PollView): string {
  if (!p.closesAt) return 'Open poll'
  const d = new Date(p.closesAt)
  if (p.closed) return `Closed ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
  const hours = Math.max(1, Math.round((d.getTime() - Date.now()) / 3600e3))
  return hours >= 48 ? `Closes in ${Math.round(hours / 24)} days` : `Closes in ${hours} hour${hours === 1 ? '' : 's'}`
}

/**
 * A post's poll. Before voting: the options as buttons. After voting (or once
 * it closes): animated result bars, the viewer's pick ticked, and the choice
 * to move or take back the vote while it is open.
 */
export function PollCard({ postId, initial }: { postId: string; initial: PollView }) {
  const [poll, setPoll] = useState(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  const voting = !poll.closed && (!poll.myOptionId || changing)
  const showBars = poll.showResults && !voting

  async function vote(optionId: string | null) {
    setBusy(optionId ?? 'remove')
    setError(null)
    const res = await fetch(`/api/vip/posts/${postId}/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionId }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    setBusy(null)
    if (!res?.ok) {
      setError(d.error || 'Your vote didn’t go through. Try again.')
      return
    }
    setPoll(d.poll)
    setChanging(false)
  }

  const max = Math.max(1, ...poll.options.map((o) => o.votes))
  return (
    <section className="mt-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3 sm:p-4" aria-label="Poll">
      <ul className="space-y-2">
        {poll.options.map((o) => {
          const pct = poll.total ? Math.round((o.votes / poll.total) * 100) : 0
          const mine = poll.myOptionId === o.id
          if (!showBars) {
            return (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => vote(o.id)}
                  disabled={!!busy || poll.closed}
                  aria-pressed={mine}
                  className={cn(
                    'vip-focus group flex w-full items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition-all duration-200 hover:-translate-y-px motion-reduce:transform-none',
                    mine ? 'border-brand-400/50 bg-brand-500/15 text-white' : 'border-white/12 text-white/85 hover:border-brand-400/40 hover:bg-white/[0.05]',
                  )}
                >
                  <span className={cn('grid h-4 w-4 shrink-0 place-items-center rounded-full border', mine ? 'border-brand-300 bg-brand-400' : 'border-white/30 group-hover:border-brand-300')} aria-hidden="true" />
                  <span className="min-w-0 flex-1">{o.label}</span>
                  {busy === o.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                </button>
              </li>
            )
          }
          return (
            <li key={o.id} className="relative overflow-hidden rounded-xl border border-white/[0.08] px-3.5 py-2.5 text-sm">
              <span
                className={cn('vip-bar-fill absolute inset-y-0 left-0 rounded-xl', mine ? 'bg-brand-500/30' : o.votes === max && poll.total > 0 ? 'bg-white/[0.12]' : 'bg-white/[0.06]')}
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
              <span className="relative flex items-center gap-2">
                <span className="min-w-0 flex-1 font-medium text-white/90">
                  {o.label}
                  {mine && <CheckCircle2 className="ml-1.5 inline h-4 w-4 text-brand-300" aria-label="(your vote)" />}
                </span>
                <span className="shrink-0 tabular-nums text-white/70">{pct}%</span>
              </span>
            </li>
          )
        })}
      </ul>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/50">
        <span className="inline-flex items-center gap-1">
          <Vote className="h-3.5 w-3.5" aria-hidden="true" />
          {poll.total.toLocaleString('en-US')} vote{poll.total === 1 ? '' : 's'}
        </span>
        <span>{closesLabel(poll)}</span>
        {!poll.closed && poll.myOptionId && !changing && (
          <>
            <button type="button" onClick={() => setChanging(true)} className="vip-focus rounded text-brand-300 hover:text-brand-200">Change vote</button>
            <button type="button" onClick={() => vote(null)} disabled={!!busy} className="vip-focus rounded text-white/50 hover:text-white">
              {busy === 'remove' ? 'Removing…' : 'Remove my vote'}
            </button>
          </>
        )}
        {changing && (
          <button type="button" onClick={() => setChanging(false)} className="vip-focus rounded text-white/50 hover:text-white">Keep my vote</button>
        )}
        {!poll.showResults && !poll.closed && <span>Results show after you vote.</span>}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
    </section>
  )
}
