'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'

/** One switch for one channel of one notification type; saves immediately. */
export function NotificationSwitch({ typeKey, channel, initial, label }: { typeKey: string; channel: 'email' | 'inapp'; initial: boolean; label: string }) {
  const [on, setOn] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setErr(null)
          const next = !on
          const res = await fetch('/api/admin/vip/notifications', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ changes: [{ key: typeKey, channel, on: next }] }),
          }).catch(() => null)
          if (res?.ok) setOn(next)
          else setErr('Not saved')
          setBusy(false)
        }}
        className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50', on ? 'bg-emerald-500' : 'bg-white/15')}
      >
        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all', on ? 'left-[18px]' : 'left-0.5')} />
      </button>
      {err && <span className="text-xs text-red-300">{err}</span>}
    </span>
  )
}

/** Switch every type's email (or in-app) on or off at once. */
export function NotificationBulk({ keys, channel, on, label }: { keys: string[]; channel: 'email' | 'inapp'; on: boolean; label: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      disabled={busy || !keys.length}
      onClick={async () => {
        if (!confirm(`${label}? (${keys.length} types)`)) return
        setBusy(true)
        await fetch('/api/admin/vip/notifications', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ changes: keys.map((key) => ({ key, channel, on })) }),
        }).catch(() => null)
        location.reload()
      }}
      className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium hover:bg-white/[0.06] disabled:opacity-50"
    >
      {label}
    </button>
  )
}
