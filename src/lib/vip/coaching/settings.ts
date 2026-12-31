import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/**
 * Coaching settings, per membership level, stored in site_settings (a missing
 * row = the default below). Edited at /admin/vip/coaching/settings.
 *
 *   vip.coaching.allowance.<TIER>     coaching calls a member may book per month
 *   vip.coaching.extraContact.<TIER>  '1' = show "want another call? contact us" once used up
 *   vip.coaching.program.<TIER>       '1' = may send a training intake for a custom program
 *   vip.coaching.copy.*               the member-facing intro lines
 *
 * The months are calendar months in the Clubhouse time zone (vip.timeZone),
 * counted by the date of the call.
 */

export const COACHING_TIERS = ['CLUB', 'PLUS', 'PREMIUM'] as const
export type CoachingTier = (typeof COACHING_TIERS)[number]

export const ALLOWANCE_DEFAULTS: Record<CoachingTier, number> = { CLUB: 0, PLUS: 0, PREMIUM: 2 }
export const EXTRA_CONTACT_DEFAULTS: Record<CoachingTier, boolean> = { CLUB: false, PLUS: false, PREMIUM: false }
export const PROGRAM_DEFAULTS: Record<CoachingTier, boolean> = { CLUB: false, PLUS: true, PREMIUM: true }
export const ALLOWANCE_MAX = 31

export const COPY_DEFAULTS = {
  callsIntro: 'Book a one-on-one call with the coaching team. Bring your questions on training, recovery, nutrition habits and routine.',
  extraNote: 'Want another call this month? Write to the team and we will see what we can arrange.',
  planIntro: 'Tell the coaching team about your goals, schedule and equipment, and they build a training program around you. It shows up here and in your Programs when it is ready.',
  wellnessNote: 'Coaching calls and training programs are general fitness and wellness guidance, not medical advice. Check with your doctor before starting a new training program.',
} as const
export type CoachingCopy = { -readonly [K in keyof typeof COPY_DEFAULTS]: string }
export const COPY_MAX = 600

export const allowanceKey = (t: CoachingTier) => `vip.coaching.allowance.${t}`
export const extraContactKey = (t: CoachingTier) => `vip.coaching.extraContact.${t}`
export const programKey = (t: CoachingTier) => `vip.coaching.program.${t}`
export const copyKey = (k: keyof CoachingCopy) => `vip.coaching.copy.${k}`

export interface CoachingSettings {
  allowance: Record<CoachingTier, number>
  extraContact: Record<CoachingTier, boolean>
  program: Record<CoachingTier, boolean>
  copy: CoachingCopy
  timeZone: string
}

const ALL_KEYS = [
  ...COACHING_TIERS.map(allowanceKey),
  ...COACHING_TIERS.map(extraContactKey),
  ...COACHING_TIERS.map(programKey),
  ...(Object.keys(COPY_DEFAULTS) as Array<keyof CoachingCopy>).map(copyKey),
  'vip.timeZone',
]

function parseInt0(raw: string | undefined, def: number): number {
  if (raw === undefined) return def
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n >= 0 ? Math.min(n, ALLOWANCE_MAX) : def
}
const parseBool = (raw: string | undefined, def: boolean) => (raw === undefined ? def : raw === '1' || raw === 'true')

export async function getCoachingSettings(): Promise<CoachingSettings> {
  const rows = await prisma.siteSetting.findMany({ where: { key: { in: ALL_KEYS } } })
  const m = new Map(rows.map((r) => [r.key, r.value]))
  const per = <T,>(fn: (t: CoachingTier) => T) => Object.fromEntries(COACHING_TIERS.map((t) => [t, fn(t)])) as Record<CoachingTier, T>
  const copy = Object.fromEntries(
    (Object.keys(COPY_DEFAULTS) as Array<keyof CoachingCopy>).map((k) => [k, m.get(copyKey(k))?.trim() || COPY_DEFAULTS[k]]),
  ) as CoachingCopy
  return {
    allowance: per((t) => parseInt0(m.get(allowanceKey(t)), ALLOWANCE_DEFAULTS[t])),
    extraContact: per((t) => parseBool(m.get(extraContactKey(t)), EXTRA_CONTACT_DEFAULTS[t])),
    program: per((t) => parseBool(m.get(programKey(t)), PROGRAM_DEFAULTS[t])),
    copy,
    timeZone: m.get('vip.timeZone')?.trim() || 'America/New_York',
  }
}

const levelOf = (tier: MembershipTier): CoachingTier | null => (tier === 'NONE' ? null : tier)

/** Calls per month for a member on this access level (0 below any paid level). */
export function allowanceFor(s: CoachingSettings, tier: MembershipTier): number {
  const t = levelOf(tier)
  return t ? s.allowance[t] : 0
}

export function extraContactFor(s: CoachingSettings, tier: MembershipTier): boolean {
  const t = levelOf(tier)
  return t ? s.extraContact[t] : false
}

/** May this level send a training intake for a custom program? Admins always may. */
export function programEligible(s: CoachingSettings, tier: MembershipTier, isAdmin = false): boolean {
  if (isAdmin) return true
  const t = levelOf(tier)
  return t ? s.program[t] : false
}

/** Lowest level with any coaching calls (for the locked notice), or null when no level has any. */
export function lowestCallsTier(s: CoachingSettings): CoachingTier | null {
  return COACHING_TIERS.find((t) => s.allowance[t] > 0) ?? null
}

export function lowestProgramTier(s: CoachingSettings): CoachingTier | null {
  return COACHING_TIERS.find((t) => s.program[t]) ?? null
}

export interface CoachingSettingsInput {
  allowance?: Partial<Record<CoachingTier, number>>
  extraContact?: Partial<Record<CoachingTier, boolean>>
  program?: Partial<Record<CoachingTier, boolean>>
  copy?: Partial<CoachingCopy>
}

export async function saveCoachingSettings(input: CoachingSettingsInput): Promise<void> {
  const writes: Array<[string, string]> = []
  for (const t of COACHING_TIERS) {
    const a = input.allowance?.[t]
    if (a !== undefined) writes.push([allowanceKey(t), String(Math.max(0, Math.min(ALLOWANCE_MAX, Math.round(a))))])
    const e = input.extraContact?.[t]
    if (e !== undefined) writes.push([extraContactKey(t), e ? '1' : '0'])
    const p = input.program?.[t]
    if (p !== undefined) writes.push([programKey(t), p ? '1' : '0'])
  }
  for (const k of Object.keys(COPY_DEFAULTS) as Array<keyof CoachingCopy>) {
    const v = input.copy?.[k]
    if (v !== undefined) writes.push([copyKey(k), v.trim().slice(0, COPY_MAX)])
  }
  for (const [key, value] of writes) {
    if (key.startsWith('vip.coaching.copy.') && !value) {
      // Blank = back to the default line.
      await prisma.siteSetting.deleteMany({ where: { key } })
      continue
    }
    await prisma.siteSetting.upsert({ where: { key }, update: { value }, create: { key, value } })
  }
}
