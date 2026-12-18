'use client'

import { memberDisplay } from '@/lib/member-price'
import { PriceTag, useMemberPricing } from './member-pricing'

/** Product-page headline price: members see regular (struck) + their price. */
export function MemberPriceHeadline({
  product,
  from,
}: {
  product: { price: number; memberPrice?: number | null; variants?: { price: number; memberPrice?: number | null }[] }
  from: boolean
}) {
  const pricing = useMemberPricing()
  const pair = memberDisplay(product, pricing)
  if (!pair) return null
  return <PriceTag list={pair.list} member={pair.member} size="lg" from={from} />
}
