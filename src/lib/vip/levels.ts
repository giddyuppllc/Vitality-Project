import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { TIER_RANK, tierAllows } from './access'

/**
 * What each membership level opens INSIDE the Clubhouse, built from the live
 * content instead of copy (docs/VIP_GAP_AUDIT.md, "December 2026 pass"):
 *
 *   • courses     published, not purchase-only, whose minimum level is this one
 *   • sessions    monthly event series (published, not cancelled) at this level
 *   • spaces      level-gated spaces (vip_spaces.minTier) at this level
 *   • Team line   the level the team set for the direct line to the team
 *   • extra lines the team writes per level on /admin/vip/levels
 *
 * Each level lists only what OPENS at that level; the cards say "Everything
 * in <lower level>" for the rest, so a renamed or re-levelled course, a new
 * series or a new space shows up on the landing page, the member's
 * membership page and the tier cards without a code change.
 */

export const LEVEL_TIERS = ['CLUB', 'PLUS', 'PREMIUM'] as const
export type LevelTier = (typeof LEVEL_TIERS)[number]

/** site_settings keys (a missing row = the default). */
export const TEAM_LINE_KEY = 'vip.teamLine.minTier'
export const levelExtraKey = (t: LevelTier) => `vip.levels.extra.${t}`

/** Team line opens at this level unless the team changes it ('OFF' turns it off). */
export const TEAM_LINE_DEFAULT: LevelTier = 'PREMIUM'
export const LEVEL_EXTRA_MAX_LINES = 8
export const LEVEL_EXTRA_MAX_CHARS = 120

export type TeamLineSetting = LevelTier | 'OFF'

export function parseTeamLine(raw: string | null | undefined): TeamLineSetting {
  const v = (raw ?? '').trim().toUpperCase()
  if (v === 'OFF') return 'OFF'
  return (LEVEL_TIERS as readonly string[]).includes(v) ? (v as LevelTier) : TEAM_LINE_DEFAULT
}

/** Extra lines: one per line, trimmed, blanks dropped, capped. */
export function parseExtraLines(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .slice(0, LEVEL_EXTRA_MAX_LINES)
    .map((l) => l.slice(0, LEVEL_EXTRA_MAX_CHARS))
}

export async function getTeamLineSetting(): Promise<TeamLineSetting> {
  const row = await prisma.siteSetting.findUnique({ where: { key: TEAM_LINE_KEY } })
  return parseTeamLine(row?.value)
}

/** Can a viewer on this access level use the Team line? Admins always can. */
export function teamLineOpen(setting: TeamLineSetting, accessTier: MembershipTier, isAdmin = false): boolean {
  if (isAdmin) return true
  if (setting === 'OFF') return false
  return tierAllows(accessTier, setting)
}

export async function getLevelExtras(): Promise<Record<LevelTier, string[]>> {
  const rows = await prisma.siteSetting.findMany({ where: { key: { in: LEVEL_TIERS.map(levelExtraKey) } } })
  const by = new Map(rows.map((r) => [r.key, r.value]))
  return { CLUB: parseExtraLines(by.get(levelExtraKey('CLUB'))), PLUS: parseExtraLines(by.get(levelExtraKey('PLUS'))), PREMIUM: parseExtraLines(by.get(levelExtraKey('PREMIUM'))) }
}

export interface LevelInclusion {
  kind: 'course' | 'series' | 'space' | 'teamline' | 'extra'
  label: string
  /** Clubhouse path the line points at (null for extra lines). */
  href: string | null
}

export type LevelInclusions = Record<LevelTier, LevelInclusion[]>

const levelOf = (t: MembershipTier | null | undefined): LevelTier => (t === 'PLUS' || t === 'PREMIUM' ? t : 'CLUB')

/** Pure: group the content rows by the level they open at. */
export function buildInclusions(a: {
  courses: Array<{ slug: string; title: string; minTier: MembershipTier }>
  series: Array<{ key: string; title: string; minTier: MembershipTier }>
  spaces: Array<{ slug: string; name: string; minTier: MembershipTier | null }>
  teamLine: TeamLineSetting
  extras: Record<LevelTier, string[]>
}): LevelInclusions {
  const out: LevelInclusions = { CLUB: [], PLUS: [], PREMIUM: [] }
  for (const c of a.courses) out[levelOf(c.minTier)].push({ kind: 'course', label: `${c.title} course`, href: `/classroom/${c.slug}` })
  const seen = new Set<string>()
  for (const e of a.series) {
    const k = `${levelOf(e.minTier)}|${e.title.trim().toLowerCase()}`
    if (seen.has(k)) continue
    seen.add(k)
    out[levelOf(e.minTier)].push({ kind: 'series', label: `${e.title} every month`, href: '/events' })
  }
  for (const s of a.spaces) {
    const t = levelOf(s.minTier)
    if (t === 'CLUB') continue // every level has the open spaces
    out[t].push({ kind: 'space', label: `The # ${s.name} space`, href: `/spaces/${s.slug}` })
  }
  if (a.teamLine !== 'OFF') out[a.teamLine].push({ kind: 'teamline', label: 'Team line: a direct line to the Vitality team', href: '/team-line' })
  for (const t of LEVEL_TIERS) for (const l of a.extras[t]) out[t].push({ kind: 'extra', label: l, href: null })
  return out
}

export async function getLevelInclusions(now = new Date()): Promise<LevelInclusions> {
  const [courses, events, spaces, teamLine, extras] = await Promise.all([
    prisma.vipCourse.findMany({
      where: { published: true, OR: [{ purchaseOnly: false }, { purchaseOnly: null }] },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { slug: true, title: true, minTier: true },
    }),
    prisma.vipEvent.findMany({
      where: { published: true, cancelledAt: null, repeatMonthly: true, startsAt: { gte: new Date(now.getTime() - 40 * 86400e3) } },
      orderBy: { startsAt: 'asc' },
      select: { id: true, seriesId: true, title: true, minTier: true },
      take: 200,
    }),
    prisma.vipSpace.findMany({
      where: { archived: false, minTier: { not: null } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { slug: true, name: true, minTier: true },
    }),
    getTeamLineSetting(),
    getLevelExtras(),
  ])
  return buildInclusions({
    courses,
    series: events.map((e) => ({ key: e.seriesId ?? e.id, title: e.title, minTier: e.minTier })),
    spaces,
    teamLine,
    extras,
  })
}

/** Everything a member on `tier` gets, lowest level first (for "Your level includes"). */
export function inclusionsUpTo(inc: LevelInclusions, tier: MembershipTier): Array<LevelInclusion & { tier: LevelTier }> {
  return LEVEL_TIERS.filter((t) => TIER_RANK[t] <= TIER_RANK[tier]).flatMap((t) => inc[t].map((i) => ({ ...i, tier: t })))
}
