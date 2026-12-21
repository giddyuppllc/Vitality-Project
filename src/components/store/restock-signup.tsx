'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { useSession } from 'next-auth/react'
import { BellRing, Check, Loader2 } from 'lucide-react'
import { TurnstileWidget } from '@/components/store/turnstile-widget'

const memoKey = (targetId: string) => `vp-restock:${targetId}`

/**
 * "Email me when it's back" for a sold-out size. Checkout still takes
 * pre-orders on a sold-out size; this is for shoppers who would rather wait.
 * Signed in: one click (account email). Guest: email + bot check. The email
 * goes out once, from the daily stock job, after the size has stock again.
 */
export function RestockSignup({ productId, variantId, label }: { productId: string; variantId: string | null; label: string }) {
  const { data: session, status } = useSession()
  const signedIn = status === 'authenticated' && !!session?.user?.email
  const targetId = variantId ?? productId
  const [waiting, setWaiting] = useState(false)
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ids = useId()

  // Already asked? Signed in: ask the server. Guest: this device remembers.
  useEffect(() => {
    setError('')
    setOpen(false)
    if (status === 'loading') return
    if (!signedIn) {
      try {
        setWaiting(window.localStorage.getItem(memoKey(targetId)) === '1')
      } catch {
        setWaiting(false)
      }
      return
    }
    let live = true
    fetch(`/api/stock-alerts?productId=${encodeURIComponent(productId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { targets: [] }))
      .then((d: { targets?: string[] }) => live && setWaiting((d.targets ?? []).includes(targetId)))
      .catch(() => live && setWaiting(false))
    return () => {
      live = false
    }
  }, [productId, targetId, signedIn, status])

  const onToken = useCallback((t: string) => setToken(t), [])
  const onExpired = useCallback(() => setToken(null), [])

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setError('')
    if (!signedIn && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.')
      return
    }
    setBusy(true)
    const res = await fetch('/api/stock-alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId, variantId, ...(signedIn ? {} : { email: email.trim(), turnstileToken: token }) }),
    }).catch(() => null)
    setBusy(false)
    if (res?.ok) {
      setWaiting(true)
      setOpen(false)
      if (!signedIn) {
        try {
          window.localStorage.setItem(memoKey(targetId), '1')
        } catch {
          /* private mode: fine */
        }
      }
      return
    }
    const d = res ? await res.json().catch(() => ({})) : {}
    setError(d.error ?? 'Could not reach the server — please try again.')
  }

  if (waiting) {
    return (
      <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200" data-testid="restock-waiting">
        <Check className="w-4 h-4 shrink-0" aria-hidden />
        We&apos;ll email you once when {label} is back in stock.
      </p>
    )
  }

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-3 space-y-2" data-testid="restock-signup">
      <p className="text-xs text-white/55">
        {label} is sold out. You can pre-order now, or get one email when it&apos;s back.
      </p>
      {signedIn ? (
        <button
          type="button"
          onClick={() => submit()}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg border border-brand-400/50 bg-brand-500/15 px-3 py-2 text-sm font-medium text-white hover:bg-brand-500/25 disabled:opacity-60 transition-colors"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellRing className="w-4 h-4" aria-hidden />}
          Email me when it&apos;s back
        </button>
      ) : !open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          aria-controls={`${ids}-form`}
          className="inline-flex items-center gap-2 rounded-lg border border-brand-400/50 bg-brand-500/15 px-3 py-2 text-sm font-medium text-white hover:bg-brand-500/25 transition-colors"
        >
          <BellRing className="w-4 h-4" aria-hidden /> Email me when it&apos;s back
        </button>
      ) : (
        <form id={`${ids}-form`} onSubmit={submit} className="space-y-2" noValidate>
          <label htmlFor={`${ids}-email`} className="block text-xs text-white/60">Your email</label>
          <div className="flex gap-2">
            <input
              id={`${ids}-email`}
              type="email"
              autoComplete="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-invalid={!!error || undefined}
              aria-describedby={error ? `${ids}-err` : undefined}
              className="flex-1 min-w-0 rounded-lg bg-dark-700 border border-white/10 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-500 hover:bg-brand-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-60 transition-colors"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Notify me
            </button>
          </div>
          <TurnstileWidget onToken={onToken} onExpired={onExpired} />
          <p className="text-[11px] text-white/40">One email, only about this item. Each email has a link to cancel.</p>
        </form>
      )}
      {error && (
        <p id={`${ids}-err`} role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </div>
  )
}
