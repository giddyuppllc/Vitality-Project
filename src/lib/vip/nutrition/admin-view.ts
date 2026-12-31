import { prisma } from '@/lib/prisma'

/** Member names/emails/tiers for the admin nutrition pages (one query for many ids). */
export async function memberCards(userIds: string[]): Promise<Map<string, { id: string; name: string; email: string; tier: string; status: string | null }>> {
  const ids = [...new Set(userIds)]
  if (!ids.length) return new Map()
  const rows = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, email: true, vipProfile: { select: { displayName: true } }, membership: { select: { tier: true, status: true } } },
  })
  return new Map(
    rows.map((u) => [u.id, { id: u.id, name: u.vipProfile?.displayName || u.name || u.email, email: u.email, tier: u.membership?.tier ?? 'NONE', status: u.membership?.status ?? null }]),
  )
}
