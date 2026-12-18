import { getTierBenefits } from '@/lib/tier-benefits'
import { MembershipClient } from './membership-client'

// The plans, prices and claims follow the LIVE tier values (admin-editable at
// /admin/membership), read on the server for every request.
export const dynamic = 'force-dynamic'

export default async function MembershipPage() {
  return <MembershipClient tiers={await getTierBenefits()} />
}
