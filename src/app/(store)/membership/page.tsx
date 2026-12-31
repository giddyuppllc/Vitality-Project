import { getTierBenefits } from '@/lib/tier-benefits'
import { getContents } from '@/lib/site-content'
import { MEMBERSHIP_BLOCKS } from '@/lib/site-content-defs'
import { MembershipClient } from './membership-client'

// The plans, prices and claims follow the LIVE tier values (admin-editable at
// /admin/membership); the page copy follows /admin/content. Both are read on
// the server for every request.
export const dynamic = 'force-dynamic'

export default async function MembershipPage() {
  const [tiers, content] = await Promise.all([getTierBenefits(), getContents(MEMBERSHIP_BLOCKS)])
  return <MembershipClient tiers={tiers} content={content} />
}
