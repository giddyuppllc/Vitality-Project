import { prisma } from '@/lib/prisma'
import { NO_PORTALS, type PortalFlags } from '@/lib/account-portals-shared'

export * from '@/lib/account-portals-shared'

/** Portal flags (rules in lib/account-portals-shared.ts) — one query for all three. */
export async function getPortalFlags(userId: string | null | undefined): Promise<PortalFlags> {
  if (!userId) return NO_PORTALS
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      orgMemberships: { select: { id: true }, take: 1 },
      membership: { select: { tier: true, status: true } },
      wholesaleAccount: { select: { status: true } },
    },
  })
  if (!u) return NO_PORTALS
  return {
    business: u.orgMemberships.length > 0,
    member: !!u.membership && u.membership.tier !== 'NONE' && u.membership.status === 'ACTIVE',
    wholesale: u.wholesaleAccount?.status === 'APPROVED',
  }
}

