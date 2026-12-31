import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getMemberAllowance, type MemberAllowance } from './allowance'

/**
 * Read models for admin → AI tools (usage dashboard, member drill-down,
 * CSV export). Server-only.
 */

/** The tier the clubhouse uses for this user: ADMIN sees everything (PREMIUM), otherwise the ACTIVE membership. */
export function effectiveTier(u: { role: string; membership: { tier: MembershipTier; status: string } | null }): MembershipTier {
  if (u.role === 'ADMIN') return 'PREMIUM'
  return u.membership && u.membership.status === 'ACTIVE' ? u.membership.tier : 'NONE'
}

export interface AiMemberRow {
  id: string
  email: string
  name: string | null
  tier: MembershipTier
}

export async function findMembers(q: string, take = 10): Promise<AiMemberRow[]> {
  const t = q.trim()
  if (t.length < 2) return []
  const users = await prisma.user.findMany({
    where: { OR: [{ email: { contains: t, mode: 'insensitive' } }, { name: { contains: t, mode: 'insensitive' } }] },
    select: { id: true, email: true, name: true, role: true, membership: { select: { tier: true, status: true } } },
    orderBy: { email: 'asc' },
    take,
  })
  return users.map((u) => ({ id: u.id, email: u.email, name: u.name, tier: effectiveTier(u) }))
}

export async function memberDetail(userId: string): Promise<null | {
  user: AiMemberRow
  allowance: MemberAllowance
  override: { customMonthly: number | null; unlimited: boolean; extraTokens: number; extraPeriod: string | null; note: string | null; updatedAt: string } | null
  conversations: number
}> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, membership: { select: { tier: true, status: true } } },
  })
  if (!u) return null
  const tier = effectiveTier(u)
  const [allowance, o, conversations] = await Promise.all([
    getMemberAllowance(u.id, tier),
    prisma.aiMemberAllowance.findUnique({ where: { userId } }),
    prisma.aiConversation.count({ where: { userId } }),
  ])
  return {
    user: { id: u.id, email: u.email, name: u.name, tier },
    allowance,
    override: o ? { customMonthly: o.customMonthly, unlimited: o.unlimited, extraTokens: o.extraTokens, extraPeriod: o.extraPeriod, note: o.note, updatedAt: o.updatedAt.toISOString() } : null,
    conversations,
  }
}

// ─── usage dashboard ────────────────────────────────────────────────────────

export interface UsageFilter {
  from: Date
  /** Exclusive. */
  to: Date
  assistantKey?: string | null
  userId?: string | null
}

function where(f: UsageFilter) {
  return {
    createdAt: { gte: f.from, lt: f.to },
    ...(f.assistantKey ? { assistantKey: f.assistantKey } : {}),
    ...(f.userId ? { userId: f.userId } : {}),
  }
}

export async function usageSummary(f: UsageFilter) {
  const w = where(f)
  const [totals, errors, byTier, byAssistant, byUser, byModel] = await Promise.all([
    prisma.aiUsage.aggregate({ where: { ...w, status: 'OK' }, _sum: { inputTokens: true, outputTokens: true, totalTokens: true, costUsd: true }, _count: true }),
    prisma.aiUsage.count({ where: { ...w, status: 'ERROR' } }),
    prisma.aiUsage.groupBy({ by: ['tier'], where: w, _sum: { totalTokens: true }, _count: true }),
    prisma.aiUsage.groupBy({ by: ['assistantKey'], where: w, _sum: { totalTokens: true }, _count: true }),
    prisma.aiUsage.groupBy({ by: ['userId'], where: { ...w, userId: { not: null } }, _sum: { totalTokens: true, costUsd: true }, _count: true, orderBy: { _sum: { totalTokens: 'desc' } }, take: 15 }),
    prisma.aiUsage.groupBy({ by: ['provider', 'model'], where: w, _sum: { totalTokens: true }, _count: true, orderBy: { _sum: { totalTokens: 'desc' } }, take: 10 }),
  ])
  const users = await prisma.user.findMany({
    where: { id: { in: byUser.map((u) => u.userId!).filter(Boolean) } },
    select: { id: true, email: true, name: true },
  })
  const uById = new Map(users.map((u) => [u.id, u]))
  return {
    calls: totals._count,
    inputTokens: totals._sum.inputTokens ?? 0,
    outputTokens: totals._sum.outputTokens ?? 0,
    totalTokens: totals._sum.totalTokens ?? 0,
    costUsd: totals._sum.costUsd ?? null,
    errors,
    byTier: byTier.map((r) => ({ tier: r.tier, tokens: r._sum.totalTokens ?? 0, calls: r._count })).sort((a, b) => b.tokens - a.tokens),
    byAssistant: byAssistant.map((r) => ({ assistantKey: r.assistantKey, tokens: r._sum.totalTokens ?? 0, calls: r._count })),
    topUsers: byUser.map((r) => ({
      userId: r.userId!,
      email: uById.get(r.userId!)?.email ?? null,
      name: uById.get(r.userId!)?.name ?? null,
      tokens: r._sum.totalTokens ?? 0,
      costUsd: r._sum.costUsd ?? null,
      calls: r._count,
    })),
    byModel: byModel.map((r) => ({ provider: r.provider, model: r.model, tokens: r._sum.totalTokens ?? 0, calls: r._count })),
  }
}

/** Tokens per calendar day (UTC date of the call). */
export async function usageByDay(f: UsageFilter): Promise<{ day: string; tokens: number; calls: number; errors: number }[]> {
  const rows = await prisma.aiUsage.findMany({ where: where(f), select: { createdAt: true, totalTokens: true, status: true }, take: 100_000 })
  const map = new Map<string, { tokens: number; calls: number; errors: number }>()
  for (const r of rows) {
    const d = r.createdAt.toISOString().slice(0, 10)
    const e = map.get(d) ?? { tokens: 0, calls: 0, errors: 0 }
    e.tokens += r.totalTokens
    e.calls += 1
    if (r.status === 'ERROR') e.errors += 1
    map.set(d, e)
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...v }))
}

export async function recentErrors(f: UsageFilter, take = 20) {
  return prisma.aiUsage.findMany({
    where: { ...where(f), status: 'ERROR' },
    orderBy: { createdAt: 'desc' },
    take,
    select: { id: true, createdAt: true, userId: true, assistantKey: true, provider: true, model: true, errorCode: true },
  })
}

export async function usageRows(f: UsageFilter, take = 50_000) {
  return prisma.aiUsage.findMany({ where: where(f), orderBy: { createdAt: 'desc' }, take })
}

/** "YYYY-MM-DD" → Date (UTC midnight); bad input → fallback. */
export function parseDay(v: string | undefined | null, fallback: Date): Date {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return fallback
  const d = new Date(`${v}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? fallback : d
}

/** Range from ?from=&to= (inclusive days), default the last 30 days. */
export function rangeFrom(sp: { from?: string | null; to?: string | null }, now = new Date()): { from: Date; to: Date; fromStr: string; toStr: string } {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const toDay = parseDay(sp.to, today)
  const fromDay = parseDay(sp.from, new Date(toDay.getTime() - 29 * 86_400_000))
  const [a, b] = fromDay <= toDay ? [fromDay, toDay] : [toDay, fromDay]
  return { from: a, to: new Date(b.getTime() + 86_400_000), fromStr: a.toISOString().slice(0, 10), toStr: b.toISOString().slice(0, 10) }
}
