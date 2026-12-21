'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { NO_PORTALS, isPortalFlags, type PortalFlags } from '@/lib/account-portals-shared'

const storageKey = (userId: string) => `vp:portals:${userId}`
/** How long this tab trusts the last answer before asking again. */
const FRESH_MS = 5 * 60_000

/**
 * The signed-in shopper's portal flags for the header's account menu. Store
 * pages are the same HTML for everyone, so this asks GET /api/account/portals —
 * once per tab every few minutes (kept in sessionStorage under the user id),
 * not on every page view. Guests never ask.
 */
export function useAccountPortals(): PortalFlags {
  const { data: session, status } = useSession()
  const userId = session?.user?.id ?? null
  const [flags, setFlags] = useState<PortalFlags>(NO_PORTALS)

  useEffect(() => {
    if (status !== 'authenticated' || !userId) {
      setFlags(NO_PORTALS)
      return
    }
    let saved: { at?: number; flags?: unknown } | null = null
    try {
      saved = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? 'null')
    } catch {}
    if (saved && isPortalFlags(saved.flags)) {
      setFlags(saved.flags)
      if (typeof saved.at === 'number' && Date.now() - saved.at < FRESH_MS) return
    } else {
      setFlags(NO_PORTALS)
    }
    let live = true
    fetch('/api/account/portals', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((p: unknown) => {
        if (!live || !isPortalFlags(p)) return
        setFlags(p)
        try {
          sessionStorage.setItem(storageKey(userId), JSON.stringify({ at: Date.now(), flags: p }))
        } catch {}
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [status, userId])

  return flags
}
