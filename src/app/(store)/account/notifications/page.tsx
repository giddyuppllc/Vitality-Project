'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { Bell, Check, Mail, ShieldCheck, AlertCircle } from 'lucide-react'

type Data = {
  marketingEmail: boolean
  categories: Array<{ key: string; label: string; description: string; on: boolean }>
  history: Array<{ id: string; subject: string | null; sentAt: string; kind: string }>
}

export default function NotificationPreferencesPage() {
  const { status } = useSession()
  const router = useRouter()
  const [data, setData] = useState<Data | null>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/auth/login')
    if (status !== 'authenticated') return
    fetch('/api/account/notifications')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setData(d))
      .catch(() => setError('Could not load your preferences.'))
  }, [status, router])

  const patch = async (body: Record<string, unknown>) => {
    setError('')
    const res = await fetch('/api/account/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      setError('Could not save — please try again.')
      return
    }
    setData(await res.json())
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  if (!data) {
    return <p className="text-white/40 py-12 text-center">{error || 'Loading...'}</p>
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <Bell className="w-5 h-5 text-brand-400" />
          <h1 className="text-2xl font-bold">Notifications</h1>
        </div>
        {saved && (
          <span className="text-xs text-emerald-400 flex items-center gap-1">
            <Check className="w-3 h-3" /> Saved
          </span>
        )}
      </div>

      {error && (
        <div className="glass rounded-2xl p-4 mb-6 border border-red-500/30 flex items-center gap-3 text-sm text-red-400">
          <AlertCircle className="w-5 h-5 shrink-0" /> {error}
        </div>
      )}

      <div className="glass rounded-2xl p-6 mb-6">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-semibold">Always on</h2>
            <p className="text-sm text-white/50 mt-1">
              Emails about your orders, payments, shipping, refunds, membership billing and account security are always sent
              — they are part of the service and can&apos;t be switched off.
            </p>
          </div>
        </div>
      </div>

      <div className="glass rounded-2xl p-6 mb-6">
        <h2 className="font-semibold mb-1">Optional emails</h2>
        <p className="text-sm text-white/40 mb-4">Choose what else we may send you.</p>
        <div className="space-y-3">
          <Row
            label="Product news & offers"
            desc="Research digests, new products and promotions. Turning this off also stops everything below."
            checked={data.marketingEmail}
            onChange={(v) => patch({ marketingEmail: v })}
          />
          {data.categories.map((c) => (
            <Row
              key={c.key}
              label={c.label}
              desc={c.description}
              checked={data.marketingEmail && c.on}
              disabled={!data.marketingEmail}
              onChange={(v) => patch({ category: c.key, on: v })}
            />
          ))}
        </div>
      </div>

      <div className="glass rounded-2xl p-6">
        <h2 className="font-semibold mb-4">Recent emails from us</h2>
        {data.history.length === 0 ? (
          <p className="text-sm text-white/40">Nothing yet.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {data.history.map((h) => (
              <li key={h.id} className="py-3 flex items-start gap-3 text-sm">
                <Mail className="w-4 h-4 text-white/30 mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="truncate">{h.subject}</p>
                  <p className="text-xs text-white/30">{new Date(h.sentAt).toLocaleString()}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function Row(props: { label: string; desc: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl bg-white/3 border border-white/5">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">{props.label}</p>
        <p className="text-xs text-white/40 mt-0.5">{props.desc}</p>
      </div>
      <label className="relative inline-flex items-center cursor-pointer shrink-0">
        <input
          type="checkbox"
          role="switch"
          aria-label={props.label}
          checked={props.checked}
          disabled={props.disabled}
          onChange={(e) => props.onChange(e.target.checked)}
          className="sr-only peer"
        />
        <div className="w-10 h-5 bg-white/10 peer-checked:bg-brand-500 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400 rounded-full transition-colors peer-disabled:opacity-50 relative after:content-[''] after:absolute after:left-0.5 after:top-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-5" />
      </label>
    </div>
  )
}
