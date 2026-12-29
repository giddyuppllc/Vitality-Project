'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useTierLabels } from '@/components/tier-labels'
import { adminInput } from './admin-vip-ui'

type Tier = 'CLUB' | 'PLUS' | 'PREMIUM'
const TIERS: Tier[] = ['CLUB', 'PLUS', 'PREMIUM']

/** Team line level + the extra "what this level includes" lines (PUT /api/admin/vip/levels). */
export function LevelsForm({ teamLine, extras, maxLines, maxChars }: { teamLine: 'OFF' | Tier; extras: Record<Tier, string[]>; maxLines: number; maxChars: number }) {
  const router = useRouter()
  const names = useTierLabels()
  const [tl, setTl] = useState(teamLine)
  const [text, setText] = useState<Record<Tier, string>>({ CLUB: extras.CLUB.join('\n'), PLUS: extras.PLUS.join('\n'), PREMIUM: extras.PREMIUM.join('\n') })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const body = {
      teamLine: tl,
      extras: Object.fromEntries(TIERS.map((t) => [t, text[t].split('\n').map((l) => l.trim()).filter(Boolean)])),
    }
    const res = await fetch('/api/admin/vip/levels', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (!res?.ok) {
      setMsg({ ok: false, text: d.error || 'Failed' })
      return
    }
    setMsg({ ok: true, text: 'Saved. The landing page, tier cards and members’ membership pages use it now.' })
    router.refresh()
  }
  return (
    <form onSubmit={save} className="glass space-y-4 rounded-2xl p-5">
      <h2 className="font-semibold">Settings</h2>
      <label className="block text-sm text-white/60">
        Team line (a private line from members to the team)
        <select className={`${adminInput} mt-1`} value={tl} onChange={(e) => setTl(e.target.value as 'OFF' | Tier)}>
          <option value="CLUB">{names.CLUB} and up</option>
          <option value="PLUS">{names.PLUS} and up</option>
          <option value="PREMIUM">{names.PREMIUM} only</option>
          <option value="OFF">Off for every level</option>
        </select>
        <span className="mt-1 block text-xs text-white/40">Members at this level see Team line in their menu and can write to the team; you answer from the Team line tab. Existing conversations stay readable when a member’s level changes.</span>
      </label>
      {TIERS.map((t) => (
        <label key={t} className="block text-sm text-white/60">
          Extra lines for {names[t]} (one per line, up to {maxLines}, {maxChars} characters each)
          <textarea className={`${adminInput} mt-1`} rows={3} value={text[t]} onChange={(e) => setText((x) => ({ ...x, [t]: e.target.value }))} />
        </label>
      ))}
      <p className="text-xs text-white/40">Use extra lines only for things the Clubhouse cannot list on its own. Courses, monthly sessions and level-gated spaces appear automatically from their own settings.</p>
      {msg && <p role="status" className={msg.ok ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>{msg.text}</p>}
      <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Save
      </button>
    </form>
  )
}
