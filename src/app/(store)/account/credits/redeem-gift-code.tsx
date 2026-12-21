'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Gift } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatPrice } from '@/lib/utils'

/** Redeem a store gift code into store credit (POST /api/account/gift-codes). */
export function RedeemGiftCode() {
  const router = useRouter()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setDone('')
    try {
      const r = await fetch('/api/account/gift-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) setError(typeof d.error === 'string' ? d.error : 'That code could not be redeemed.')
      else {
        setDone(`${formatPrice(d.amountCents)} added. Your store credit is now ${formatPrice(d.balanceCents)}.`)
        setCode('')
        router.refresh()
      }
    } catch {
      setError('Network error — try again.')
    }
    setBusy(false)
  }

  return (
    <section id="gift-code" className="glass rounded-2xl p-6 mb-8 scroll-mt-28" aria-labelledby="gift-h">
      <div className="flex items-center gap-3 mb-1">
        <Gift className="w-5 h-5 text-brand-400" />
        <h2 id="gift-h" className="font-semibold">Have a gift code?</h2>
      </div>
      <p className="text-sm text-white/40 mb-4">Enter it here and the amount becomes store credit on this account.</p>
      <form onSubmit={submit} className="flex flex-col sm:flex-row gap-2">
        <label htmlFor="gift-code-input" className="sr-only">Gift code</label>
        <input
          id="gift-code-input"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="VP-XXXX-XXXX-XXXX"
          autoComplete="off"
          spellCheck={false}
          className="flex-1 min-w-0 rounded-xl bg-white/5 border border-white/10 px-3 py-2.5 text-sm font-mono uppercase tracking-wider placeholder:normal-case placeholder:tracking-normal"
          aria-describedby="gift-msg"
        />
        <Button type="submit" loading={busy} disabled={!code.trim()}>Redeem</Button>
      </form>
      <div id="gift-msg" aria-live="polite">
        {error && <p role="alert" className="text-sm text-red-400 mt-3">{error}</p>}
        {done && <p className="text-sm text-emerald-400 mt-3">{done}</p>}
      </div>
    </section>
  )
}
