import { getTierBenefits } from '@/lib/tier-benefits'
import { cardOffer } from '@/lib/membership-card'
import { MembershipClient } from './membership-client'

// The plans, prices and claims follow the LIVE tier values (admin-editable at
// /admin/membership), read on the server for every request.
export const dynamic = 'force-dynamic'

export default async function MembershipPage() {
  // Card payment (QuickBooks Payments) is offered only while it is connected.
  const [tiers, card] = await Promise.all([getTierBenefits(), cardOffer().catch(() => null)])
  return <MembershipClient tiers={tiers} cardTokenUrl={card?.tokenUrl ?? null} />
}
