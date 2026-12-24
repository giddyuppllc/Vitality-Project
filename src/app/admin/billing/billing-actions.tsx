'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { adminFetch } from '@/lib/admin-fetch'

export function DisconnectQuickBooks() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant="secondary"
        size="sm"
        loading={busy}
        onClick={async () => {
          if (!confirm('Disconnect QuickBooks? Card payment disappears from the site and card members get Zelle invoices until it is connected again.')) return
          setBusy(true)
          setErr(null)
          const r = await adminFetch('/api/admin/quickbooks/disconnect', { method: 'POST' })
          setBusy(false)
          if (!r.ok) return setErr(r.error)
          router.refresh()
        }}
      >
        Disconnect
      </Button>
      {err && <p className="text-xs text-red-400">{err}</p>}
    </div>
  )
}

export function RetryCharge({ membershipId }: { membershipId: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        loading={busy}
        onClick={async () => {
          setBusy(true)
          setMsg(null)
          const r = await adminFetch('/api/admin/membership-billing/retry', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ membershipId }),
          })
          setBusy(false)
          setMsg(r.ok ? { ok: true, text: 'Charged.' } : { ok: false, text: r.error })
          router.refresh()
        }}
      >
        Retry charge
      </Button>
      {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</p>}
    </div>
  )
}
