'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Loader2, Send } from 'lucide-react'

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const data = res ? await res.json().catch(() => ({})) : {}
  return { ok: !!res?.ok, data }
}

const field = 'vip-focus mt-1.5 w-full rounded-xl border border-white/12 bg-white/[0.05] p-3 text-sm'

/** Start a Team line conversation. */
export function NewTeamThread({ subjectMax, bodyMax }: { subjectMax: number; bodyMax: number }) {
  const router = useRouter()
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await post('/api/vip/team-line', { subject, body })
    setBusy(false)
    if (!r.ok) {
      setError(String(r.data.error || 'Could not send — try again.'))
      return
    }
    router.push(`/team-line/${r.data.id}`)
  }
  return (
    <form onSubmit={submit} className="vip-surface space-y-3 p-5" data-testid="team-line-new">
      <h2 className="font-semibold">Write to the team</h2>
      <label className="block text-sm text-white/75">
        Subject
        <input value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} maxLength={subjectMax} className={field} />
      </label>
      <label className="block text-sm text-white/75">
        Message
        <textarea value={body} onChange={(e) => setBody(e.target.value)} required minLength={10} maxLength={bodyMax} rows={5} className={field} />
      </label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button type="submit" disabled={busy || subject.trim().length < 3 || body.trim().length < 10} className="vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
        Send to the team
      </button>
    </form>
  )
}

/** Reply in a conversation (member or team — the endpoint decides). */
export function TeamThreadReply({ endpoint, extra, bodyMax, label = 'Reply', placeholder }: { endpoint: string; extra?: Record<string, unknown>; bodyMax: number; label?: string; placeholder?: string }) {
  const router = useRouter()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await post(endpoint, { ...extra, body })
    setBusy(false)
    if (!r.ok) {
      setError(String(r.data.error || 'Could not send — try again.'))
      return
    }
    setBody('')
    router.refresh()
  }
  return (
    <form onSubmit={submit} className="space-y-2" data-testid="team-line-reply">
      <label className="block text-sm text-white/75">
        {label}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={bodyMax} rows={4} placeholder={placeholder} className={field} />
      </label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button type="submit" disabled={busy || !body.trim()} className="vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
        Send
      </button>
    </form>
  )
}
