'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'

export function CancelRestockButton({ token }: { token: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const [error, setError] = useState('')

  const cancel = async () => {
    setState('busy')
    const res = await fetch('/api/stock-alerts/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    }).catch(() => null)
    if (res?.ok) return setState('done')
    const d = res ? await res.json().catch(() => ({})) : {}
    setError(d.error ?? 'Could not reach the server — please try again.')
    setState('error')
  }

  if (state === 'done') {
    return <p role="status" className="text-emerald-300">Done — the request is removed. We won&apos;t email you about it.</p>
  }
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={cancel}
        disabled={state === 'busy'}
        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-60 text-white font-medium transition-colors"
      >
        {state === 'busy' && <Loader2 className="w-4 h-4 animate-spin" />} Remove request
      </button>
      {state === 'error' && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </div>
  )
}
