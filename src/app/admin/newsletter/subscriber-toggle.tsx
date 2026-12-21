'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { adminFetch } from '@/lib/admin-fetch'

/** Unsubscribe / resubscribe one address (PATCH /api/admin/newsletter/[id], audit-logged). */
export function SubscriberToggle({ id, email, unsubscribed }: { id: string; email: string; unsubscribed: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    const msg = unsubscribed
      ? `Resubscribe ${email}? Only do this if they asked you to. A pending address still has to confirm by email.`
      : `Unsubscribe ${email}? They will stop getting the newsletter.`
    if (!window.confirm(msg)) return
    setBusy(true)
    setError(null)
    const r = await adminFetch(`/api/admin/newsletter/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscribed: unsubscribed }),
    })
    setBusy(false)
    if (!r.ok) setError(r.error)
    else router.refresh()
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className={`text-xs px-2.5 py-1.5 rounded-lg border transition-colors disabled:opacity-50 ${
          unsubscribed
            ? 'border-brand-400/40 text-brand-300 hover:bg-brand-500/10'
            : 'border-white/10 text-white/60 hover:text-red-300 hover:border-red-400/40'
        }`}
      >
        {busy ? 'Saving…' : unsubscribed ? 'Resubscribe' : 'Unsubscribe'}
      </button>
      {error ? <span role="alert" className="text-[11px] text-red-400">{error}</span> : null}
    </span>
  )
}
