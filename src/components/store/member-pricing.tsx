'use client'

import { createContext, useContext } from 'react'
import { formatPrice } from '@/lib/utils'
import { NON_MEMBER, type MemberPricing } from '@/lib/member-price'

const Ctx = createContext<MemberPricing>(NON_MEMBER)

/** Set once in the store layout from the signed-in user's ACTIVE membership. */
export function MemberPricingProvider({ value, children }: { value: MemberPricing; children: React.ReactNode }) {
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
  const { isMember, tierLabel } = useMemberPricing()
  const big = size === 'lg' ? 'text-4xl' : size === 'md' ? 'text-lg' : 'text-sm'
  const small = size === 'lg' ? 'text-xl' : 'text-sm'
  const fromLabel = from ? (
    <span className="text-[11px] text-white/40 uppercase tracking-wider">from</span>
  ) : null
  if (!isMember || member >= list) {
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
        {tierLabel ? `${tierLabel} member price` : 'Member price'}
      </span>
    </span>
  )
}
