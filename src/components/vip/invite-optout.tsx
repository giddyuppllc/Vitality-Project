'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'

export function InviteOptOut({ h, t }: { h: string; t: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  async function confirm() {
    setState('busy')
    const res = await fetch('/api/vip/invites/optout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ h, t }),
    }).catch(() => null)
    setState(res?.ok ? 'done' : 'error')
  }
  if (state === 'done') {
    return <p role="status" className="mt-2 text-sm text-emerald-300">Done. Members can no longer send invites to this address.</p>
  }
  return (
    <div className="mt-2 space-y-4">
      <p className="text-sm text-white/70">A Clubhouse member sent you an invite. Stop members from sending invites to this address?</p>
      {state === 'error' && <p role="alert" className="text-sm text-red-300">That didn’t work. Open the link again from the invite email.</p>}
      <button
        type="button"
        onClick={confirm}
        disabled={state === 'busy'}
        className="vip-focus inline-flex h-10 items-center gap-2 rounded-xl bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
      >
        {state === 'busy' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Don’t send me invites
      </button>
    </div>
  )
}
