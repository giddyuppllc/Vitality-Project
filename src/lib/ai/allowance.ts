import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getVipSetting } from '@/lib/vip/settings'
import { zonedParts, zonedTimeToUtc } from '@/lib/vip/time'
import { ASSIGNABLE_TIERS, type AssistantSettings } from './config'

/**
 * Monthly AI token allowances for the clubhouse assistant.
 *
 *   tier allowance     AiTierAllowance (admin → AI tools → Allowances); a
 *                      missing row = DEFAULT_TIER_ALLOWANCE; 0 = no access
 *   member override    AiMemberAllowance: custom monthly amount or unlimited,
 *                      plus extra tokens for one month
 *   used               sum of AiUsage.totalTokens for the member this period
 *
 * The month ("period", YYYY-MM) is counted in the clubhouse time zone
 * (vip.timeZone), so allowances reset at midnight on the 1st there. No job
 * runs: a new month simply has no usage rows yet.
 */

export type AllowanceTier = (typeof ASSIGNABLE_TIERS)[number]

export const DEFAULT_TIER_ALLOWANCE: Record<AllowanceTier, number> = {
  CLUB: 0,
  PLUS: 200_000,
  PREMIUM: 2_000_000,
}

export const MAX_ALLOWANCE = 1_000_000_000

export interface TierAllowance {
  monthlyTokens: number
  unlimited: boolean
  saved: boolean
}

export async function getTierAllowances(): Promise<Record<AllowanceTier, TierAllowance>> {
  const rows = await prisma.aiTierAllowance.findMany()
  const by = new Map(rows.map((r) => [r.tier, r]))
  const out = {} as Record<AllowanceTier, TierAllowance>
  for (const t of ASSIGNABLE_TIERS) {
    const r = by.get(t)
    out[t] = r ? { monthlyTokens: r.monthlyTokens, unlimited: r.unlimited, saved: true } : { monthlyTokens: DEFAULT_TIER_ALLOWANCE[t], unlimited: false, saved: false }
  }
  return out
}

function tokensOf(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[,_\s]/g, '')) : Number.NaN
  if (!Number.isFinite(n) || n < 0 || n > MAX_ALLOWANCE) return null
  return Math.floor(n)
}

export async function saveTierAllowances(input: unknown): Promise<{ ok: true; changed: Record<string, { monthlyTokens: number; unlimited: boolean }> } | { ok: false; error: string }> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Nothing to save.' }
  const cur = await getTierAllowances()
  const changed: Record<string, { monthlyTokens: number; unlimited: boolean }> = {}
  const writes: { tier: AllowanceTier; monthlyTokens: number; unlimited: boolean }[] = []
  for (const t of ASSIGNABLE_TIERS) {
    const v = (input as Record<string, unknown>)[t]
    if (v === undefined) continue
    if (!v || typeof v !== 'object') return { ok: false, error: 'Bad allowance.' }
    const o = v as { monthlyTokens?: unknown; unlimited?: unknown }
    const monthlyTokens = o.monthlyTokens === undefined ? cur[t].monthlyTokens : tokensOf(o.monthlyTokens)
    if (monthlyTokens === null) return { ok: false, error: `Enter a whole number of tokens (0 to ${MAX_ALLOWANCE.toLocaleString()}).` }
    const unlimited = typeof o.unlimited === 'boolean' ? o.unlimited : cur[t].unlimited
    writes.push({ tier: t, monthlyTokens, unlimited })
    if (monthlyTokens !== cur[t].monthlyTokens || unlimited !== cur[t].unlimited || !cur[t].saved) changed[t] = { monthlyTokens, unlimited }
  }
  for (const w of writes) {
    await prisma.aiTierAllowance.upsert({ where: { tier: w.tier }, create: w, update: { monthlyTokens: w.monthlyTokens, unlimited: w.unlimited } })
  }
  return { ok: true, changed }
}

// ─── the month ──────────────────────────────────────────────────────────────

export async function clubTimeZone(): Promise<string> {
  const tz = await getVipSetting('vip.timeZone')
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz
  } catch {
    return 'America/New_York'
  }
}

/** "YYYY-MM" for `at` in `timeZone`. */
export function periodKey(at: Date, timeZone: string): string {
  const z = zonedParts(at, timeZone)
  return `${z.year}-${String(z.month).padStart(2, '0')}`
}

/** Midnight on the 1st of the next month in `timeZone`. */
export function nextResetAt(at: Date, timeZone: string): Date {
  const z = zonedParts(at, timeZone)
  const y = z.month === 12 ? z.year + 1 : z.year
  const m = z.month === 12 ? 1 : z.month + 1
  return zonedTimeToUtc(y, m, 1, 0, 0, timeZone)
}

// ─── a member's allowance ───────────────────────────────────────────────────

export interface MemberAllowance {
  period: string
  resetsAt: string
  /** null = unlimited. */
  limit: number | null
  used: number
  /** null = unlimited. */
  remaining: number | null
  source: 'tier' | 'custom' | 'unlimited'
  /** Extra tokens granted for this month (already inside `limit`). */
  extra: number
  hasOverride: boolean
}

export async function usedTokens(userId: string, period: string): Promise<number> {
  const agg = await prisma.aiUsage.aggregate({
    where: { userId, period, assistantKey: 'clubhouse' },
    _sum: { totalTokens: true },
  })
  return agg._sum.totalTokens ?? 0
}

export async function getMemberAllowance(userId: string, tier: MembershipTier, now = new Date()): Promise<MemberAllowance> {
  const tz = await clubTimeZone()
  const period = periodKey(now, tz)
  const [tiers, override, used] = await Promise.all([getTierAllowances(), prisma.aiMemberAllowance.findUnique({ where: { userId } }), usedTokens(userId, period)])
  const t = (ASSIGNABLE_TIERS as readonly string[]).includes(tier) ? tiers[tier as AllowanceTier] : { monthlyTokens: 0, unlimited: false }
  const extra = override && override.extraPeriod === period ? override.extraTokens : 0
  let limit: number | null
  let source: MemberAllowance['source']
  const custom = override?.customMonthly ?? null
  if (override?.unlimited || (custom === null && t.unlimited)) {
    limit = null
    source = 'unlimited'
  } else if (custom !== null) {
    limit = custom + extra
    source = 'custom'
  } else {
    limit = t.monthlyTokens + extra
    source = 'tier'
  }
  return {
    period,
    resetsAt: nextResetAt(now, tz).toISOString(),
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    source,
    extra,
    hasOverride: !!override,
  }
}

/** A member override counts as access granted by the team (even outside the assistant's tiers). */
function overrideGrants(o: { customMonthly: number | null; unlimited: boolean; extraTokens: number; extraPeriod: string | null } | null, period: string): boolean {
  if (!o) return false
  return o.unlimited || (o.customMonthly ?? 0) > 0 || (o.extraPeriod === period && o.extraTokens > 0)
}

export type AccessDenial = 'disabled' | 'not_configured' | 'tier' | 'no_allowance' | 'exhausted'

export interface AssistantAccess {
  allowed: boolean
  reason: AccessDenial | null
  allowance: MemberAllowance
}

/**
 * Can this member use the clubhouse assistant right now?
 * `providerReady` = an admin has a usable provider saved.
 */
export async function clubhouseAccess(
  viewer: { userId: string; accessTier: MembershipTier },
  assistant: AssistantSettings,
  providerReady: boolean,
  now = new Date(),
): Promise<AssistantAccess> {
  const allowance = await getMemberAllowance(viewer.userId, viewer.accessTier, now)
  const override = allowance.hasOverride ? await prisma.aiMemberAllowance.findUnique({ where: { userId: viewer.userId } }) : null
  const deny = (reason: AccessDenial): AssistantAccess => ({ allowed: false, reason, allowance })
  if (!assistant.enabled) return deny('disabled')
  if (!providerReady) return deny('not_configured')
  const granted = overrideGrants(override, allowance.period)
  if (!granted && !assistant.tiers.includes(viewer.accessTier)) return deny('tier')
  if (allowance.limit === 0) return deny('no_allowance')
  if (allowance.remaining !== null && allowance.remaining <= 0) return deny('exhausted')
  return { allowed: true, reason: null, allowance }
}

export interface MemberOverrideInput {
  customMonthly?: unknown
  unlimited?: unknown
  /** Set this month's extra tokens to this amount. */
  extraTokens?: unknown
  /** Add to this month's extra tokens. */
  addExtra?: unknown
  note?: unknown
}

export async function saveMemberOverride(userId: string, input: MemberOverrideInput, adminId: string, now = new Date()): Promise<{ ok: true; saved: { customMonthly: number | null; unlimited: boolean; extraTokens: number; extraPeriod: string | null } } | { ok: false; error: string }> {
  const period = periodKey(now, await clubTimeZone())
  const cur = await prisma.aiMemberAllowance.findUnique({ where: { userId } })
  let customMonthly: number | null = cur?.customMonthly ?? null
  if (input.customMonthly !== undefined) {
    if (input.customMonthly === null || input.customMonthly === '') customMonthly = null
    else {
      const n = tokensOf(input.customMonthly)
      if (n === null) return { ok: false, error: 'Enter a whole number of tokens for the custom allowance.' }
      customMonthly = n
    }
  }
  const curExtra = cur && cur.extraPeriod === period ? cur.extraTokens : 0
  let extraTokens = curExtra
  if (input.extraTokens !== undefined) {
    const n = tokensOf(input.extraTokens)
    if (n === null) return { ok: false, error: 'Enter a whole number of extra tokens.' }
    extraTokens = n
  }
  if (input.addExtra !== undefined) {
    const n = tokensOf(input.addExtra)
    if (n === null) return { ok: false, error: 'Enter a whole number of tokens to add.' }
    extraTokens = Math.min(MAX_ALLOWANCE, extraTokens + n)
  }
  const unlimited = typeof input.unlimited === 'boolean' ? input.unlimited : (cur?.unlimited ?? false)
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 300) || null : (cur?.note ?? null)
  const data = { customMonthly, unlimited, extraTokens, extraPeriod: extraTokens > 0 ? period : null, note, updatedBy: adminId }
  await prisma.aiMemberAllowance.upsert({ where: { userId }, create: { userId, ...data }, update: data })
  return { ok: true, saved: { customMonthly, unlimited, extraTokens, extraPeriod: data.extraPeriod } }
}
