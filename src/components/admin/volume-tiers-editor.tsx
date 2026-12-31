'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Save, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { adminFetch } from '@/lib/admin-fetch'

interface Config {
  tiers: Array<{ atLeast: number; pct: number }>
  qualifyingCategorySlugs: string[]
  membersToo: boolean
}

/**
 * The store-wide "buy more, save more" table (lib/volume-tiers). The cart
 * engine and the /stacks pages read the saved table, so what is shown is
 * what is charged.
 */
export function VolumeTiersEditor({
  config,
  defaults,
  categories,
  excluded,
}: {
  config: Config
  defaults: Config
  categories: Array<{ slug: string; name: string; products: number }>
  /** Categories that never count (supplies, stacks). */
  excluded: string[]
}) {
  const router = useRouter()
  const [tiers, setTiers] = useState(
    [...config.tiers].sort((a, b) => a.atLeast - b.atLeast).map((t) => ({ atLeast: String(t.atLeast), pct: String(t.pct) })),
  )
  const [cats, setCats] = useState<string[]>(config.qualifyingCategorySlugs)
  const [membersToo, setMembersToo] = useState<boolean>(!!config.membersToo)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const save = async (next?: Config) => {
    setSaving(true)
    setMsg(null)
    const body: Config = next ?? {
      tiers: tiers.map((t) => ({ atLeast: Math.floor(Number(t.atLeast)), pct: Math.floor(Number(t.pct)) })),
      qualifyingCategorySlugs: cats,
      membersToo,
    }
    const res = await adminFetch<{ config: Config }>('/api/admin/stacks/volume-tiers', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    setSaving(false)
    if (!res.ok) return setMsg({ ok: false, text: res.error })
    setTiers(res.data.config.tiers.map((t) => ({ atLeast: String(t.atLeast), pct: String(t.pct) })))
    setCats(res.data.config.qualifyingCategorySlugs)
    setMembersToo(!!res.data.config.membersToo)
    setMsg({ ok: true, text: 'Saved. Carts and the stack pages use the new tiers now.' })
    router.refresh()
  }

  const notCounting = categories.filter((c) => !excluded.includes(c.slug) && !cats.includes(c.slug) && c.products > 0)

  return (
    <div className="glass rounded-2xl p-6 space-y-4" data-testid="volume-tiers">
      <div>
        <h2 className="font-semibold text-white/85">Volume tiers</h2>
        <p className="text-xs text-white/45 mt-1">
          Buy this many qualifying items in one order, get this % off them. Units in a stack with its own set price do not
          count here.
        </p>
      </div>
      <div className="space-y-2">
        {tiers.map((t, i) => (
          <div key={i} className="flex items-center gap-2 text-sm">
            <span className="text-white/60">Buy</span>
            <input
              type="number"
              min={2}
              max={50}
              aria-label={`Tier ${i + 1} item count`}
              value={t.atLeast}
              onChange={(e) => setTiers((s) => s.map((x, j) => (j === i ? { ...x, atLeast: e.target.value } : x)))}
              className="w-20 px-3 py-1.5 rounded-lg bg-dark-700 border border-white/10 text-white"
            />
            <span className="text-white/60">or more, save</span>
            <input
              type="number"
              min={1}
              max={50}
              aria-label={`Tier ${i + 1} percent`}
              value={t.pct}
              onChange={(e) => setTiers((s) => s.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))}
              className="w-20 px-3 py-1.5 rounded-lg bg-dark-700 border border-white/10 text-white"
            />
            <span className="text-white/60">%</span>
            <button type="button" aria-label="Remove tier" onClick={() => setTiers((s) => s.filter((_, j) => j !== i))} className="p-1 text-red-300 hover:bg-red-500/20 rounded">
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
        {tiers.length === 0 && <p className="text-sm text-white/50">No volume discount: carts are priced without one.</p>}
        {tiers.length < 6 && (
          <button
            type="button"
            onClick={() => setTiers((s) => [...s, { atLeast: String((Number(s[s.length - 1]?.atLeast) || 1) + 1), pct: String((Number(s[s.length - 1]?.pct) || 0) + 5) }])}
            className="text-xs text-brand-300 hover:underline inline-flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> Add a tier
          </button>
        )}
      </div>
      <div>
        <p className="text-sm font-medium text-white/70 mb-2">Categories that count</p>
        <div className="grid sm:grid-cols-3 gap-2">
          {categories
            .filter((c) => !excluded.includes(c.slug))
            .map((c) => (
              <label key={c.slug} className="flex items-center gap-2 text-sm text-white/75 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cats.includes(c.slug)}
                  onChange={(e) => setCats((s) => (e.target.checked ? [...s, c.slug] : s.filter((x) => x !== c.slug)))}
                  className="w-4 h-4 rounded accent-brand-500"
                />
                {c.name} <span className="text-white/35 text-xs">({c.products})</span>
              </label>
            ))}
        </div>
        {notCounting.length > 0 && (
          <p className="text-xs text-amber-300 mt-2" data-testid="volume-not-counting">
            Not counting toward the tiers now: {notCounting.map((c) => c.name).join(', ')}.
          </p>
        )}
        <p className="text-xs text-white/40 mt-1">{excluded.join(' and ')} never count.</p>
      </div>
      <label className="flex items-start gap-2 text-sm text-white/75 cursor-pointer">
        <input
          type="checkbox"
          checked={membersToo}
          onChange={(e) => setMembersToo(e.target.checked)}
          className="w-4 h-4 mt-0.5 rounded accent-brand-500"
          data-testid="volume-members-too"
        />
        <span>
          Members get these too
          <span className="block text-xs text-white/40">
            Off: members pay their member price and get no volume % or stack set price on top. On: members get both.
          </span>
        </span>
      </label>
      {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-300' : 'text-red-400'}`} role="status">{msg.text}</p>}
      <div className="flex gap-3">
        <Button type="button" onClick={() => save()} disabled={saving}>
          <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save tiers'}
        </Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={() => confirm('Go back to the built-in tier (3+ items → 25%, retail shoppers only) and categories?') && save(defaults)}>
          Use built-in tiers
        </Button>
      </div>
    </div>
  )
}
