'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { SlidersHorizontal } from 'lucide-react'

type Tier = 'CLUB' | 'PLUS' | 'PREMIUM'
const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, '')
const input = 'w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm focus:outline-none focus:border-brand-400'

/**
 * Admin: adjust one member's account — points, store credit, peptide
 * credits, tier, comp/extend, note. Reason required; audited; one press of
 * Apply = one adjustment (a double submit changes nothing).
 */
export function AccountAdjustPanel({ userId, currentTier, tiers }: { userId: string; currentTier: string | null; tiers: Array<{ tier: Tier; label: string }> }) {
  const router = useRouter()
  const [f, setF] = useState({ points: '', credit: '', peptides: '', tier: '', days: '', activate: false, note: '', reason: '' })
  const [key, setKey] = useState(newKey)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }))

  const apply = async () => {
    const a: Record<string, unknown> = { reason: f.reason }
    const int = (s: string) => (Number.isInteger(Number(s)) ? Number(s) : NaN)
    if (f.points.trim()) a.points = int(f.points)
    if (f.credit.trim()) a.creditCents = Math.round(Number(f.credit.replace(/[$,]/g, '')) * 100)
    if (f.peptides.trim()) a.peptideCredits = int(f.peptides)
    if (f.days.trim()) a.extendDays = int(f.days)
    if (f.tier) a.tier = f.tier
    if (f.activate) a.activate = true
    if (f.note.trim()) a.note = f.note
    if (Object.values(a).some((v) => typeof v === 'number' && Number.isNaN(v))) return setMsg({ kind: 'err', text: 'Whole numbers for points, credits and days; dollars for store credit.' })
    setBusy(true)
    setMsg(null)
    const res = await fetch(`/api/admin/customers/${userId}/adjust`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, adjustment: a }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setMsg({ kind: 'err', text: j.error ?? 'Failed' })
    setMsg({ kind: 'ok', text: j.duplicate ? 'Already applied.' : `Done: ${j.parts.join(', ')}.` })
    setF({ points: '', credit: '', peptides: '', tier: '', days: '', activate: false, note: '', reason: '' })
    setKey(newKey())
    router.refresh()
  }

  return (
    <div className="glass rounded-2xl p-5 space-y-3" data-testid="account-adjust">
      <h3 className="font-semibold text-sm flex items-center gap-2"><SlidersHorizontal className="w-4 h-4 text-brand-400" /> Adjust account</h3>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-white/55">Points ±<input className={input} inputMode="numeric" value={f.points} onChange={(e) => set('points', e.target.value)} placeholder="500 or -200" /></label>
        <label className="text-xs text-white/55">Store credit $ ±<input className={input} inputMode="decimal" value={f.credit} onChange={(e) => set('credit', e.target.value)} placeholder="10.00" /></label>
        <label className="text-xs text-white/55">Peptide credits ±<input className={input} inputMode="numeric" value={f.peptides} onChange={(e) => set('peptides', e.target.value)} placeholder="1" /></label>
        <label className="text-xs text-white/55">Extend (days)<input className={input} inputMode="numeric" value={f.days} onChange={(e) => set('days', e.target.value)} placeholder="30" /></label>
      </div>
      <label className="block text-xs text-white/55">Tier {currentTier ? `(now ${currentTier})` : '(no membership — pick one to comp)'}
        <select className={input} value={f.tier} onChange={(e) => set('tier', e.target.value)}>
          <option value="">No change</option>
          {tiers.map((t) => <option key={t.tier} value={t.tier}>{t.label}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm text-white/70"><input type="checkbox" checked={f.activate} onChange={(e) => set('activate', e.target.checked)} /> Comp: make the membership active</label>
      <label className="block text-xs text-white/55">Note (optional)<textarea className={`${input} min-h-[52px]`} value={f.note} onChange={(e) => set('note', e.target.value)} maxLength={2000} /></label>
      <label className="block text-xs text-white/55">Reason (required)<input className={input} value={f.reason} onChange={(e) => set('reason', e.target.value)} maxLength={500} placeholder="Why — kept in the audit log" /></label>
      {msg && <p role={msg.kind === 'err' ? 'alert' : 'status'} className={`text-sm ${msg.kind === 'err' ? 'text-red-300' : 'text-emerald-300'}`}>{msg.text}</p>}
      <button type="button" onClick={apply} disabled={busy || f.reason.trim().length < 3} className="w-full min-h-[44px] rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white text-sm font-semibold">
        {busy ? 'Applying…' : 'Apply adjustment'}
      </button>
    </div>
  )
}
