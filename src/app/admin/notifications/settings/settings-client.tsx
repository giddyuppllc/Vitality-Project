'use client'

import { useState } from 'react'
import { Mail, Bell, AlertCircle, Check } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'

type Item = {
  key: string
  label: string
  subject: string
  trigger: string
  audience: string
  kind: string
  channels: string[]
  status: string
  sent30: number
}

const KIND_STYLE: Record<string, string> = {
  transactional: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  marketing: 'bg-purple-500/10 text-purple-300 border-purple-500/20',
  admin: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
}
const AUDIENCE: Record<string, string> = {
  customer: 'Customer',
  member: 'Member',
  wholesale: 'Wholesale buyer',
  affiliate: 'Affiliate',
  admin: 'You (owner)',
}

export function NotificationSettingsClient(props: {
  groups: Array<{ group: string; items: Item[] }>
  toggles: Record<string, boolean>
  stuckOrderDays: number
  adminEmailSet: boolean
}) {
  const [toggles, setToggles] = useState(props.toggles)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [stuckDays, setStuckDays] = useState(String(props.stuckOrderDays))

  const save = async (body: Record<string, unknown>, tag: string) => {
    setBusy(tag)
    setError('')
    const res = await adminFetch<{ toggles: Record<string, boolean> }>('/api/admin/notifications/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    setBusy(null)
    if (!res.ok) {
      setError(res.error)
      return false
    }
    setToggles(res.data.toggles)
    setSaved(tag)
    setTimeout(() => setSaved((s) => (s === tag ? '' : s)), 1500)
    return true
  }

  const flip = (settingKey: string, on: boolean) => {
    setToggles((t) => ({ ...t, [settingKey]: on }))
    void save({ toggles: { [settingKey]: on } }, settingKey).then((ok) => {
      if (!ok) setToggles((t) => ({ ...t, [settingKey]: !on }))
    })
  }

  return (
    <div className="space-y-8">
      {!props.adminEmailSet && (
        <div className="glass rounded-2xl p-4 border border-amber-500/30 flex items-start gap-3 text-sm">
          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
          <p className="text-amber-200/90">
            No owner alert email is set, so owner alert emails have nowhere to go. Add one in Settings → Alerts &amp; contacts. Bell alerts still work.
          </p>
        </div>
      )}
      {error && (
        <div className="glass rounded-2xl p-4 border border-red-500/30 flex items-center gap-3 text-sm text-red-300">
          <AlertCircle className="w-5 h-5 shrink-0" /> {error}
        </div>
      )}

      <div className="glass rounded-2xl p-5 flex flex-wrap items-end gap-4">
        <label className="text-sm">
          <span className="block text-white/60 mb-1">Alert me when a paid order hasn&apos;t shipped after</span>
          <span className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={60}
              value={stuckDays}
              onChange={(e) => setStuckDays(e.target.value)}
              className="w-20 bg-dark-700 border border-white/10 rounded-lg px-3 py-1.5 text-white"
            />
            <span className="text-white/60">days</span>
          </span>
        </label>
        <button
          type="button"
          disabled={busy === 'stuck'}
          onClick={() => {
            const n = Number.parseInt(stuckDays, 10)
            if (!Number.isFinite(n) || n < 1 || n > 60) {
              setError('Days must be between 1 and 60.')
              return
            }
            void save({ stuckOrderDays: n }, 'stuck')
          }}
          className="px-3 py-1.5 rounded-lg bg-brand-500/20 hover:bg-brand-500/30 border border-brand-500/40 text-sm disabled:opacity-50"
        >
          {saved === 'stuck' ? 'Saved' : 'Save'}
        </button>
      </div>

      {props.groups.map((g) => (
        <section key={g.group}>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white/40 mb-3">{g.group}</h2>
          <div className="glass rounded-2xl divide-y divide-white/5">
            {g.items.map((n) => (
              <div key={n.key} className="px-5 py-4 flex flex-col md:flex-row md:items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{n.label}</span>
                    <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${KIND_STYLE[n.kind] ?? ''}`}>
                      {n.kind}
                    </span>
                    <span className="text-[11px] text-white/40">to {AUDIENCE[n.audience] ?? n.audience}</span>
                    {n.status === 'new' && (
                      <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-brand-500/30 text-brand-300">
                        new
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-white/50 mt-1">{n.trigger}</p>
                  <p className="text-xs text-white/30 mt-0.5 truncate">
                    “{n.subject}” · {n.sent30} sent in 30 days · <code className="text-white/30">{n.key}</code>
                  </p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  {n.channels.map((ch) => {
                    const settingKey = `notify.${n.key}.${ch}`
                    const on = toggles[settingKey] ?? true
                    const Icon = ch === 'email' ? Mail : Bell
                    return (
                      <label key={ch} className="flex items-center gap-2 text-xs text-white/60 cursor-pointer">
                        <Icon className="w-3.5 h-3.5" />
                        {ch === 'email' ? 'Email' : 'Bell'}
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label={`${n.label} — ${ch === 'email' ? 'email' : 'admin bell'}`}
                          checked={on}
                          disabled={busy === settingKey}
                          onChange={(e) => flip(settingKey, e.target.checked)}
                          className="sr-only peer"
                        />
                        <span className="w-9 h-5 bg-white/10 peer-checked:bg-brand-500 rounded-full relative transition-colors after:content-[''] after:absolute after:left-0.5 after:top-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-4 peer-disabled:opacity-50" />
                        {saved === settingKey && <Check className="w-3 h-3 text-emerald-400" />}
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
