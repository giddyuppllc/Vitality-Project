'use client'

import { useState } from 'react'
import { Loader2, Mail, Send } from 'lucide-react'

/**
 * "Email a friend your link" (POST /api/vip/invites). Only rendered while
 * email invites are switched on; the copy-link next to it always works.
 */
export function InviteForm({ sent30 }: { sent30: number }) {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'busy'>('idle')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [count, setCount] = useState(sent30)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState('busy')
    setMsg(null)
    const res = await fetch('/api/vip/invites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    setState('idle')
    if (!res?.ok) {
      setMsg({ ok: false, text: d.error || 'Could not send the invite.' })
      return
    }
    setMsg({ ok: true, text: d.message })
    setEmail('')
    setCount((n) => n + 1)
  }

  return (
    <form onSubmit={submit} className="mt-4 border-t border-white/[0.06] pt-4" aria-label="Email an invite">
      <p className="flex items-center gap-2 text-sm font-medium text-white/85">
        <Mail className="h-4 w-4 text-brand-300" aria-hidden="true" /> Or email it to a friend
      </p>
      <div className="mt-2 flex gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Friend’s email address</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="off"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="friend@example.com"
            className="vip-focus h-10 w-full rounded-xl border border-white/12 bg-white/[0.05] px-3 text-sm text-white placeholder:text-white/40"
          />
        </label>
        <button
          type="submit"
          disabled={state === 'busy' || !email.trim()}
          className="vip-focus inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 px-3.5 text-sm font-semibold text-white hover:bg-white/[0.06] disabled:opacity-40"
        >
          {state === 'busy' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
          Send
        </button>
      </div>
      <p className="mt-2 text-xs text-white/50">
        One email with your link, sent from the Clubhouse. Each address can get one invite every 30 days.
        {count > 0 && ` You’ve sent ${count} in the last 30 days.`}
      </p>
      {msg && (
        <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'vip-swap mt-2 text-sm text-emerald-300' : 'mt-2 text-sm text-red-300'}>
          {msg.text}
        </p>
      )}
    </form>
  )
}
