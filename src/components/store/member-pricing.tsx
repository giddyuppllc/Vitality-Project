'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { formatPrice } from '@/lib/utils'
import { NON_MEMBER, type MemberPricing } from '@/lib/member-price'

const Ctx = createContext<MemberPricing>(NON_MEMBER)

const storageKey = (userId: string) => `vp:member-pricing:${userId}`

function isPricing(v: unknown): v is MemberPricing {
  const p = v as MemberPricing | null
  return !!p && typeof p.isMember === 'boolean' && typeof p.discountPct === 'number'
}

/**
 * Member pricing for the signed-in shopper, wrapped once around the store.
 *
 * The store's pages are the same HTML for everyone (so they can be served
 * from cached catalogue data without a per-user database read); this
 * provider then asks GET /api/membership/pricing who the shopper is. Until
 * it answers — or for a guest — prices are the regular ones. The last answer
 * is kept for this tab, under the user's id, so the next page shows the
 * member price at once (and is checked again). Checkout never relies on this:
 * the cart and checkout price everything on the server (lib/pricing).
 *
 * `enabled` is false on tenant (gym) storefronts, which show regular prices.
 */
export function MemberPricingProvider({ enabled = true, children }: { enabled?: boolean; children: React.ReactNode }) {
  const { data: session, status } = useSession()
  const userId = session?.user?.id ?? null
  const [value, setValue] = useState<MemberPricing>(NON_MEMBER)

  useEffect(() => {
    if (!enabled || status === 'loading') {
      setValue(NON_MEMBER)
      return
    }
    // Guests ask too: a promotion for everyone (lib/promotions) shows them a
    // sale price. The answer is per shopper and never cached.
    const who = userId ?? 'guest'
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey(who)) ?? 'null')
      setValue(isPricing(saved) ? saved : NON_MEMBER)
    } catch {
      setValue(NON_MEMBER)
    }
    let live = true
    fetch('/api/membership/pricing', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((p: unknown) => {
        if (!live || !isPricing(p)) return
        setValue(p)
        try {
          sessionStorage.setItem(storageKey(who), JSON.stringify(p))
        } catch {}
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [enabled, status, userId])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useMemberPricing(): MemberPricing {
  return useContext(Ctx)
}

/**
 * A price as a member sees it: regular price struck through in red, the
 * member price beside it, labelled. Non-members (or no saving) see the
 * regular price only.
 */
export function PriceTag({
  list,
  member,
  size = 'md',
  from = false,
}: {
  list: number
  member: number
  size?: 'sm' | 'md' | 'lg'
  from?: boolean
}) {
  const { isMember, tierLabel, promo } = useMemberPricing()
  const big = size === 'lg' ? 'text-4xl' : size === 'md' ? 'text-lg' : 'text-sm'
  const small = size === 'lg' ? 'text-xl' : 'text-sm'
  const fromLabel = from ? (
    <span className="text-[11px] text-white/40 uppercase tracking-wider">from</span>
  ) : null
  if (member >= list) {
    return (
      <span className="inline-flex items-baseline gap-1.5">
        {fromLabel}
        <span className={`${big} font-bold text-white`}>{formatPrice(list)}</span>
      </span>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5" data-testid="member-price">
      {fromLabel}
      <span className={`${small} text-white/55 line-through decoration-red-500 decoration-2`} aria-label={`Regular price ${formatPrice(list)}`}>
        {formatPrice(list)}
      </span>
      <span className={`${big} font-bold text-emerald-300`}>{formatPrice(member)}</span>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/80">
        {isMember ? (tierLabel ? `${tierLabel} member price` : 'Member price') : promo?.labels[0] ?? 'Sale price'}
      </span>
    </span>
  )
}
