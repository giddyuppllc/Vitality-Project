'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Award, Loader2 } from 'lucide-react'
import { adminInput } from './admin-vip-ui'

/** Award a ready-made badge or a custom team badge to one member. */
export function BadgeAwardForm({
  userId,
  presets,
  have,
}: {
  userId: string
  presets: Array<{ key: string; label: string; automatic: boolean }>
  have: string[]
}) {
  const router = useRouter()
  const [choice, setChoice] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const available = presets.filter((p) => !have.includes(p.key))
  const custom = choice === '__custom'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const res = await fetch(`/api/admin/vip/members/${userId}/badges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'award', badgeKey: custom ? null : choice, label: custom ? label : null }),
    })
    const d = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) {
      setMsg({ ok: false, text: d.error || 'Could not award the badge' })
      return
    }
    setMsg({ ok: true, text: d.awarded ? 'Badge awarded. The member is told in the app.' : 'The member already has that badge.' })
    setChoice('')
    setLabel('')
    router.refresh()
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-2" aria-label="Award a badge">
      <div className="flex flex-wrap gap-2">
        <label className="min-w-[14rem] flex-1">
          <span className="sr-only">Badge</span>
          <select value={choice} onChange={(e) => setChoice(e.target.value)} className={adminInput}>
            <option value="">Choose a badge…</option>
            {available.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
                {p.automatic ? ' (normally automatic)' : ''}
              </option>
            ))}
            <option value="__custom">Custom team badge…</option>
          </select>
        </label>
        {custom && (
          <label className="min-w-[14rem] flex-1">
            <span className="sr-only">Badge name</span>
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Badge name, e.g. Workshop host" className={adminInput} />
          </label>
        )}
        <button
          type="submit"
          disabled={busy || !choice || (custom && !label.trim())}
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Award className="h-4 w-4" aria-hidden="true" />}
          Award
        </button>
      </div>
      {msg && (
        <p role="status" className={msg.ok ? 'text-xs text-emerald-300' : 'text-xs text-red-300'}>
          {msg.text}
        </p>
      )}
    </form>
  )
}
