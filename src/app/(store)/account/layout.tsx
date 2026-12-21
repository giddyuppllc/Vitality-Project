import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getPortalFlags } from '@/lib/account-portals'
import { AccountShell } from '@/components/store/account-shell'
import { getSiteConfig } from '@/lib/site-settings'

/**
 * Account area. The sidebar shows the portals this shopper can open
 * (Membership always; Clubhouse, Business portal, Wholesale portal when they
 * qualify — lib/account-portals) from one query here. Each page still guards
 * itself.
 */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions)
  const [portals, config] = await Promise.all([getPortalFlags(session?.user?.id), getSiteConfig()])
  return (
    <AccountShell portals={portals} referralOn={config.referral.enabled}>
      {children}
    </AccountShell>
  )
}
