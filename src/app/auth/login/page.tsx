'use client'

import { useState, Suspense } from 'react'
import { signIn } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Lock } from 'lucide-react'

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  )
}

function LoginInner() {
  const params = useSearchParams()
  // Only follow internal redirects to avoid open-redirect risk. Accept either
  // ?next= (our own links) or ?callbackUrl= (what the server auth-guards send,
  // e.g. /auth/login?callbackUrl=/account/support) so users return to where
  // they were instead of getting dumped on the storefront.
  const rawNext = params.get('next') ?? params.get('callbackUrl')
  const next = rawNext && rawNext.startsWith('/') ? rawNext : null
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // Two-step sign-in: after the password matched on an account with it on.
  const [needCode, setNeedCode] = useState(false)
  const [code, setCode] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')

    const res = await signIn('credentials', {
      email,
      password,
      ...(needCode ? { code } : {}),
      redirect: false,
    })

    if (res?.error) {
      if (res.error === 'TWO_FACTOR_REQUIRED') {
        setNeedCode(true)
      } else if (res.error === 'TWO_FACTOR_INVALID') {
        setNeedCode(true)
        setError('That code did not match. Try the newest code from your app, or a recovery code.')
      } else if (res.error === 'TWO_FACTOR_LOCKED') {
        setNeedCode(true)
        setError('Too many wrong codes. Wait 15 minutes and try again.')
      } else {
        setNeedCode(false)
        setCode('')
        setError('Invalid email/username or password')
      }
      setLoading(false)
    } else {
      // An explicit ?next= wins; otherwise ask the server where this user
      // should land. Affiliates can't be detected from the client session
      // (their role often stays CUSTOMER), so the destination is resolved
      // server-side against the Affiliate table. Fall back to '/' on error.
      let dest = next
      if (!dest) {
        try {
          const r = await fetch('/api/auth/post-login')
          if (r.ok) {
            const data = await r.json()
            if (typeof data?.path === 'string' && data.path.startsWith('/')) {
              dest = data.path
            }
          }
        } catch {
          // ignore — fall back to the storefront
        }
      }
      // Hard navigation (NOT router.push) so the navbar + every client
      // component re-reads the freshly-set session cookie. A soft SPA push
      // leaves the navbar's useSession() stale — it keeps showing "Sign In",
      // so the user clicks it and loops back to the login screen even though
      // they are actually authenticated.
      window.location.assign(dest ?? '/products')
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-dark-900">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="w-12 h-12 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6 text-brand-400" />
          </div>
          <h1 className="text-2xl font-bold">Sign In</h1>
          <p className="text-white/40 mt-1">Welcome back to The Vitality Project</p>
        </div>

        <div className="glass rounded-2xl p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            <Input
              label="Email or username"
              type="text"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com or your username"
              autoComplete="username"
              error={needCode ? undefined : error}
              disabled={needCode}
            />
            <Input
              label="Password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              disabled={needCode}
            />
            {needCode && (
              <div className="rounded-xl border border-brand-500/20 bg-brand-500/5 p-4 space-y-3">
                <p className="text-sm text-white/70">
                  Two-step sign-in is on for this account. Enter the 6-digit code from your authenticator app,
                  or one of your recovery codes.
                </p>
                <Input
                  label="Authentication code"
                  type="text"
                  inputMode="numeric"
                  required
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  autoComplete="one-time-code"
                  error={error}
                />
                <button
                  type="button"
                  onClick={() => {
                    setNeedCode(false)
                    setCode('')
                    setError('')
                  }}
                  className="text-xs text-white/50 hover:text-white"
                >
                  Use a different account
                </button>
              </div>
            )}
            <div className="-mt-2 text-right">
              <Link href="/auth/reset-password" className="text-xs text-brand-400 hover:text-brand-300">
                Forgot password?
              </Link>
            </div>
            <Button type="submit" loading={loading} className="w-full" size="lg">
              {needCode ? 'Verify and sign in' : 'Sign In'}
            </Button>
          </form>

          <p className="text-center text-sm text-white/40 mt-6">
            Don&apos;t have an account?{' '}
            <Link href="/auth/register" className="text-brand-400 hover:text-brand-300">
              Create one
            </Link>
          </p>

          {/* B2B partner path */}
          <div className="mt-6 pt-6 border-t border-white/10">
            <div className="text-center">
              <p className="text-xs uppercase tracking-widest text-brand-300/70 mb-2">For Partners</p>
              <p className="text-sm text-white/50 mb-3">
                Run a gym, clinic, or wellness practice?
              </p>
              <Link
                href="/business/apply"
                className="inline-flex items-center gap-1.5 text-sm text-brand-400 hover:text-brand-300 font-medium"
              >
                Become a Vitality Partner →
              </Link>
              <p className="text-[11px] text-white/30 mt-2">
                Earn commission on every sale through your location
              </p>
              <Link
                href="/wholesale"
                className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white mt-4"
              >
                Buying for a business? Inquire about wholesale →
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
