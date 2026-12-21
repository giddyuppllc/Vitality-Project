'use client'

import { createContext, useContext } from 'react'
import { DEFAULT_TIER_LABELS, type TierKey, type TierLabels } from '@/lib/membership-tiers'

/**
 * The live membership tier names for client components. The root layout
 * reads them on the server (getTierLabels(), cached and invalidated when the
 * admin saves a tier) and provides them here, so a renamed tier shows its new
 * name everywhere without a client fetch. Outside a provider (tests, isolated
 * renders) the built-in defaults are used.
 */
const Ctx = createContext<TierLabels>(DEFAULT_TIER_LABELS)

export function TierLabelsProvider({ labels, children }: { labels: TierLabels; children: React.ReactNode }) {
  return <Ctx.Provider value={labels}>{children}</Ctx.Provider>
}

export function useTierLabels(): TierLabels {
  return useContext(Ctx)
}

/** A tier's live display name, usable from server and client components. */
export function TierName({ tier }: { tier: TierKey }) {
  return <>{useTierLabels()[tier]}</>
}

/** The "minimum level" <option>s for admin access selects, with live names. */
export function TierAccessOptions() {
  const n = useTierLabels()
  return (
    <>
      <option value="CLUB">{n.CLUB} and up</option>
      <option value="PLUS">{n.PLUS} and up</option>
      <option value="PREMIUM">{n.PREMIUM} only</option>
    </>
  )
}
