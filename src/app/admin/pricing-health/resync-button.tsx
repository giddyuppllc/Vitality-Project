'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export function ResyncButton() {
  const router = useRouter()
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <span className="inline-flex items-center gap-3">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          const r = await fetch('/api/admin/pricing-health/resync', { method: 'POST' })
          const d = await r.json().catch(() => ({}))
          setBusy(false)
          setMsg(r.ok ? `Fixed ${d.fixed} product${d.fixed === 1 ? '' : 's'}.` : d.error ?? 'Failed')
          router.refresh()
        }}
        className="min-h-[36px] px-3 rounded-lg bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white text-sm font-semibold"
      >
        {busy ? 'Fixing…' : 'Re-derive from sizes'}
      </button>
      {msg && <span role="status" className="text-sm text-emerald-300">{msg}</span>}
    </span>
  )
}
