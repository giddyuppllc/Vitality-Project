'use client'

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * Products this browser looked at recently — product ids only (refs), newest
 * first, kept in localStorage on this device. Names, photos and prices are
 * always read fresh from the public product API when the list is shown.
 */
export const RECENTLY_VIEWED_MAX = 12

interface RecentlyViewedState {
  ids: string[]
  record: (productId: string) => void
  clear: () => void
}

export function pushRecent(ids: string[], productId: string, max = RECENTLY_VIEWED_MAX): string[] {
  return [productId, ...ids.filter((id) => id !== productId)].slice(0, max)
}

export const useRecentlyViewed = create<RecentlyViewedState>()(
  persist(
    (set) => ({
      ids: [],
      record: (productId) => set((s) => ({ ids: pushRecent(s.ids, productId) })),
      clear: () => set({ ids: [] }),
    }),
    {
      name: 'vp_recently_viewed',
      version: 1,
      partialize: (s) => ({ ids: s.ids }),
      // Keep only plausible ids, in case storage was edited by hand.
      merge: (persisted, current) => {
        const raw = (persisted as { ids?: unknown })?.ids
        const ids = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 64).slice(0, RECENTLY_VIEWED_MAX) : []
        return { ...current, ids }
      },
    },
  ),
)
