'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { adminFetch } from '@/lib/admin-fetch'

/** Void an unused gift code (PATCH /api/admin/gift-codes/[id], audit-logged). */
export function VoidGiftButton({ id, code }: { id: string; code: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm(`Void ${code}? It can no longer be redeemed.`)) return
          setBusy(true)
          setError(null)
          const r = await adminFetch(`/api/admin/gift-codes/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'void' }),
          })
          setBusy(false)
          if (!r.ok) setError(r.error)
          else router.refresh()
        }}
        className="text-xs px-2.5 py-1.5 rounded-lg border border-white/10 text-white/60 hover:text-red-300 hover:border-red-400/40 transition-colors disabled:opacity-50"
      >
        {busy ? 'Voiding…' : 'Void'}
      </button>
      {error ? <span role="alert" className="text-[11px] text-red-400">{error}</span> : null}
    </span>
  )
}
