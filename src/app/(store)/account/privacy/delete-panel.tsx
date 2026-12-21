'use client'

import { useState } from 'react'
import Link from 'next/link'
import { signOut } from 'next-auth/react'
import { AlertTriangle } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

export function DeleteAccountPanel({ needsCode, hasPassword }: { needsCode: boolean; hasPassword: boolean }) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, code: code || undefined, confirm }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(typeof d.error === 'string' ? d.error : 'Your account could not be deleted. Try again.')
        setBusy(false)
        return
      }
      await signOut({ callbackUrl: '/' })
    } catch {
      setError('Network error — try again.')
      setBusy(false)
    }
  }

  return (
    <section className="glass rounded-2xl p-6 border border-red-500/20" aria-labelledby="del-h">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
        <div className="flex-1">
          <h2 id="del-h" className="font-semibold">Delete my account</h2>
          <p className="text-sm text-white/50 mt-1 max-w-xl">
            Your name, email, phone numbers, saved addresses, wishlist, cart, email preferences, referral link, two-step settings and
            clubhouse posts are removed, and you are signed out everywhere. Orders are kept for our records without your name or email.
            Store credit, loyalty points and any membership end with the account. This can’t be undone.
          </p>

          {!hasPassword ? (
            <p className="text-sm text-white/60 mt-4">
              This account has no password yet. <Link href="/auth/reset-password" className="text-brand-400 hover:text-brand-300">Set one</Link> first, then come back here.
            </p>
          ) : !open ? (
            <Button variant="danger" className="mt-4" onClick={() => setOpen(true)}>Delete my account…</Button>
          ) : (
            <form onSubmit={submit} className="space-y-4 mt-5 max-w-sm">
              <Input label="Current password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              {needsCode && (
                <Input label="Two-step code (or a recovery code)" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
              )}
              <Input
                label="Type DELETE to confirm"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
              <div className="flex gap-2">
                <Button type="submit" variant="danger" loading={busy} disabled={confirm !== 'DELETE' || !password || (needsCode && !code)}>
                  Permanently delete
                </Button>
                <Button type="button" variant="ghost" onClick={() => { setOpen(false); setError('') }}>Cancel</Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
