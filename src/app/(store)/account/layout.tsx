import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getPortalFlags } from '@/lib/account-portals'
import { AccountShell } from '@/components/store/account-shell'

/**
 * Account area. The sidebar shows the portals this shopper can open
 * (Membership always; Clubhouse, Business portal, Wholesale portal when they
 * qualify — lib/account-portals) from one query here. Each page still guards
 * itself.
 */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions)
  const portals = await getPortalFlags(session?.user?.id)
  return <AccountShell portals={portals}>{children}</AccountShell>
}
