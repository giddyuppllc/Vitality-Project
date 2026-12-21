import { prisma } from '@/lib/prisma'

/**
 * Presence: when a member was last in the Clubhouse (VipProfile.lastActiveAt,
 * migration 016). Written at most once every 5 minutes per member (one
 * conditional upsert from the members' layout). A member who switches off
 * "Show when I'm active" (hideActivity) is never shown as active — and, as on
 * most networks, then doesn't see others' activity either.
 */

export const PRESENCE_WRITE_EVERY_MS = 5 * 60_000
export const ACTIVE_NOW_MS = 10 * 60_000

export async function touchPresence(userId: string): Promise<void> {
  const cutoff = new Date(Date.now() - PRESENCE_WRITE_EVERY_MS)
  await prisma.$executeRaw`
    INSERT INTO vip_profiles (id, "userId", "lastActiveAt", "createdAt", "updatedAt")
    VALUES (${`vp_${crypto.randomUUID()}`}, ${userId}, now(), now(), now())
    ON CONFLICT ("userId") DO UPDATE SET "lastActiveAt" = now()
    WHERE vip_profiles."lastActiveAt" IS NULL OR vip_profiles."lastActiveAt" < ${cutoff}`
}

export type Presence = 'now' | 'today' | 'week' | null

export function presenceOf(lastActiveAt: Date | string | null | undefined, hidden: boolean, now = Date.now()): Presence {
  if (hidden || !lastActiveAt) return null
  const age = now - new Date(lastActiveAt).getTime()
  if (age < ACTIVE_NOW_MS) return 'now'
  if (age < 86400e3) return 'today'
  if (age < 7 * 86400e3) return 'week'
  return null
}

export const PRESENCE_LABEL: Record<Exclude<Presence, null>, string> = {
  now: 'Active now',
  today: 'Active today',
  week: 'Active this week',
}

/** Does the viewer see others' activity? (not if they hide their own) */
export async function viewerSeesPresence(userId: string): Promise<boolean> {
  const p = await prisma.vipProfile.findUnique({ where: { userId }, select: { hideActivity: true } })
  return !p?.hideActivity
}
