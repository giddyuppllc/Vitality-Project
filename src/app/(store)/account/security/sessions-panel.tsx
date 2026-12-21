'use client'

import { useCallback, useEffect, useState } from 'react'
import { Laptop, Loader2, LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatDate } from '@/lib/utils'

type Row = { id: string; device: string; ip: string | null; createdAt: string; lastSeenAt: string; current: boolean }

function ago(iso: string) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (m < 10) return 'Active now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h} h ago`
  return formatDate(iso)
}

export function SessionsPanel() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    fetch('/api/account/security/sessions', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { sessions: Row[] }) => setRows(d.sessions))
      .catch(() => setError('Could not load your signed-in devices. Refresh to try again.'))
  }, [])
  useEffect(load, [load])

  async function act(body: Record<string, string>, key: string) {
    setBusy(key)
    setError('')
    setNotice('')
    const r = await fetch('/api/account/security/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const d = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) setError(typeof d.error === 'string' ? d.error : 'That did not work. Try again.')
    else {
      if (body.action === 'others') setNotice(d.count ? `Signed out ${d.count} other ${d.count === 1 ? 'device' : 'devices'}.` : 'No other devices were signed in.')
      load()
    }
  }

  const others = rows?.filter((r) => !r.current).length ?? 0

  return (
    <section className="glass rounded-2xl p-6" aria-labelledby="sess-h">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
        <div>
          <h2 id="sess-h" className="font-semibold">Where you’re signed in</h2>
          <p className="text-sm text-white/40 mt-0.5">Sign out any device you don’t recognise. Changing your password signs out every other device.</p>
        </div>
        {others > 0 && (
          <Button
            variant="secondary"
            size="sm"
            loading={busy === 'others'}
            onClick={() => {
              if (window.confirm('Sign out every device except this one?')) void act({ action: 'others' }, 'others')
            }}
          >
            <LogOut className="w-4 h-4" /> Sign out all other devices
          </Button>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-400 mb-3">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-400 mb-3">{notice}</p>}

      {!rows && !error && (
        <p className="flex items-center gap-2 text-sm text-white/50" aria-busy="true">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading…
        </p>
      )}
      {rows && rows.length === 0 && <p className="text-sm text-white/40">No signed-in devices are recorded yet.</p>}
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-white/5">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-3">
              <div className="w-9 h-9 rounded-lg bg-white/5 flex items-center justify-center shrink-0">
                <Laptop className="w-4 h-4 text-white/60" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium flex items-center gap-2">
                  {r.device}
                  {r.current && <span className="text-[11px] px-2 py-0.5 rounded-full bg-brand-500/15 text-brand-300 border border-brand-500/30">This device</span>}
                </p>
                <p className="text-xs text-white/40">
                  {r.current ? 'Active now' : ago(r.lastSeenAt)} · signed in {formatDate(r.createdAt)}
                  {r.ip ? ` · ${r.ip}` : ''}
                </p>
              </div>
              {!r.current && (
                <Button variant="ghost" size="sm" loading={busy === r.id} onClick={() => act({ action: 'revoke', id: r.id }, r.id)} aria-label={`Sign out ${r.device}`}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
