'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { Check, Copy, Link2, Loader2, Share2, XCircle } from 'lucide-react'
import { useWishlist } from '@/hooks/useWishlist'

/**
 * Share-my-wishlist panel (account wishlist page, signed-in shoppers).
 * Making a link first saves this device's list to the account, so the shared
 * page shows what the shopper sees here. "Stop sharing" kills the link.
 */
export function WishlistShare() {
  const { data: session } = useSession()
  const items = useWishlist((s) => s.items)
  const [path, setPath] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!session?.user?.id) return
    let cancelled = false
    fetch('/api/wishlist/share')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return
        setPath(d?.share?.path ?? null)
        setLoaded(true)
      })
      .catch(() => setLoaded(true))
    return () => {
      cancelled = true
    }
  }, [session?.user?.id])

  if (!session?.user?.id || !loaded) return null
  // Nothing to share and no live link to revoke.
  if (!path && items.length === 0) return null

  const url = path && typeof window !== 'undefined' ? `${window.location.origin}${path}` : path

  async function create() {
    setBusy(true)
    setError(null)
    try {
      await fetch('/api/wishlist', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productIds: items.map((i) => i.id) }),
      })
      const res = await fetch('/api/wishlist/share', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Could not make a link')
      setPath(d.share?.path ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make a link')
    } finally {
      setBusy(false)
    }
  }

  async function revoke() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/wishlist/share', { method: 'DELETE' })
      if (!res.ok) throw new Error('Could not stop sharing')
      setPath(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not stop sharing')
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Copy failed — select the link and copy it.')
    }
  }

  return (
    <div className="glass rounded-2xl p-5 mb-6" data-testid="wishlist-share">
      <div className="flex items-start gap-3">
        <Share2 className="w-5 h-5 text-brand-400 mt-0.5 shrink-0" aria-hidden />
        <div className="flex-1 min-w-0 space-y-3">
          <div>
            <h2 className="font-semibold">Share your wishlist</h2>
            <p className="text-xs text-white/45 mt-0.5">
              Anyone with the link can see the products on your list (not your email or address). Only your first name is shown.
            </p>
          </div>
          {path ? (
            <>
              <div className="flex flex-col sm:flex-row gap-2">
                <label htmlFor="wishlist-share-url" className="sr-only">Share link</label>
                <input
                  id="wishlist-share-url"
                  readOnly
                  value={url ?? ''}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-dark-900 border border-white/10 text-sm text-white/80 focus:border-brand focus:outline-none"
                />
                <button type="button" onClick={copy} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-brand-500 hover:bg-brand-400 text-white text-sm font-medium transition-colors">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy link'}
                </button>
              </div>
              <div className="flex flex-wrap gap-4 text-xs">
                <button type="button" onClick={create} disabled={busy} className="inline-flex items-center gap-1 text-white/50 hover:text-white disabled:opacity-50">
                  <Link2 className="w-3.5 h-3.5" /> New link (the old one stops working)
                </button>
                <button type="button" onClick={revoke} disabled={busy} className="inline-flex items-center gap-1 text-red-300/80 hover:text-red-300 disabled:opacity-50">
                  <XCircle className="w-3.5 h-3.5" /> Stop sharing
                </button>
              </div>
            </>
          ) : (
            <button type="button" onClick={create} disabled={busy || items.length === 0} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-white/10 hover:border-brand-400/50 hover:bg-brand-500/10 text-sm transition-colors disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} Create share link
            </button>
          )}
          {error && <p className="text-xs text-red-300" role="alert">{error}</p>}
        </div>
      </div>
    </div>
  )
}
