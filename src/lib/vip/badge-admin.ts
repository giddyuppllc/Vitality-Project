import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { awardBadge, REWARD_BADGES } from './badges'

/**
 * Team-awarded badges (/admin/vip/members/:id). Badges share vip_user_badges
 * with the automatic ones (rewards milestones, fitness challenges), so an
 * award is exactly-once per member + key and the member is told through the
 * existing `badge.earned` notification sweep.
 *
 * The team can award a ready-made team badge, any automatic badge by hand,
 * or a custom one (key `team:<slug>`). Revoking deletes the row; an automatic
 * badge comes back by itself if the member still meets its rule.
 */

export const TEAM_BADGES = [
  { key: 'team.founding_member', label: 'Founding member' },
  { key: 'team.community_helper', label: 'Community helper' },
  { key: 'team.event_regular', label: 'Event regular' },
  { key: 'team.top_contributor', label: 'Top contributor' },
  { key: 'team.ambassador', label: 'Clubhouse ambassador' },
] as const

/** Every badge the team can pick from a list. */
export const PRESET_BADGES: Array<{ key: string; label: string; automatic: boolean }> = [
  ...TEAM_BADGES.map((b) => ({ key: b.key, label: b.label, automatic: false })),
  ...REWARD_BADGES.map((b) => ({ key: b.key, label: b.label, automatic: true })),
]

const AUTOMATIC_PREFIXES = ['rewards.', 'challenge:']

export function isAutomaticBadge(key: string): boolean {
  return AUTOMATIC_PREFIXES.some((p) => key.startsWith(p))
}

export function customBadgeKey(label: string): string | null {
  const slug = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
  return slug ? `team:${slug}` : null
}

export type BadgeAdminResult = { ok: true; awarded?: boolean; revoked?: boolean; badgeKey: string } | { ok: false; status: number; error: string }

export async function teamAwardBadge(a: { userId: string; actorId: string; badgeKey?: string | null; label?: string | null }): Promise<BadgeAdminResult> {
  const user = await prisma.user.findUnique({ where: { id: a.userId }, select: { id: true } })
  if (!user) return { ok: false, status: 404, error: 'Member not found' }
  let key: string | null = null
  let label: string | null = null
  if (a.badgeKey) {
    const preset = PRESET_BADGES.find((b) => b.key === a.badgeKey)
    if (!preset) return { ok: false, status: 400, error: 'Unknown badge' }
    key = preset.key
    label = a.label?.trim() || preset.label
  } else {
    label = a.label?.trim() || null
    if (!label) return { ok: false, status: 400, error: 'Give the badge a name' }
    key = customBadgeKey(label)
    if (!key) return { ok: false, status: 400, error: 'Use letters or numbers in the badge name' }
  }
  label = label.slice(0, 80)
  const awarded = await awardBadge(a.userId, key, label)
  if (awarded) {
    await logAudit({ userId: a.actorId, action: 'vip.badge.award', entityType: 'User', entityId: a.userId, metadata: { badgeKey: key, label } })
  }
  return { ok: true, awarded, badgeKey: key }
}

export async function teamRevokeBadge(a: { userId: string; actorId: string; badgeKey: string }): Promise<BadgeAdminResult> {
  const r = await prisma.vipUserBadge.deleteMany({ where: { userId: a.userId, badgeKey: a.badgeKey } })
  if (r.count === 0) return { ok: false, status: 404, error: 'The member does not have that badge' }
  await logAudit({ userId: a.actorId, action: 'vip.badge.revoke', entityType: 'User', entityId: a.userId, metadata: { badgeKey: a.badgeKey } })
  return { ok: true, revoked: true, badgeKey: a.badgeKey }
}
