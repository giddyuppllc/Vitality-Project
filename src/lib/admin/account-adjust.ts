import { Prisma, type MembershipTier } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { awardPoints, spendPoints, InsufficientPointsError, type Tx } from '@/lib/vip/points'
import { getTierBenefits } from '@/lib/tier-benefits'
import { PAID_TIERS } from '@/lib/membership-tiers'

/**
 * Admin changes to a member's account — points, store credit, free-peptide
 * credits, tier, comp/extend days, a note — from /admin/customers/[id] or in
 * bulk for a whole tier (/admin/membership), and promo grants.
 *
 * Rules:
 *   - A reason is required; every change writes an AuditLog row in the SAME
 *     transaction (action `account.adjust`), plus one AccountAdjustment row per
 *     part.
 *   - Exactly-once: the caller passes a key (one per press of "Apply", or
 *     `promo:<id>:<user>` for a grant). Each part's AccountAdjustment row has a
 *     unique key derived from it, written in the same transaction as the
 *     change, so a repeat changes nothing and reports `duplicate`.
 *   - Points go through the shared ledger (lib/vip/points awardPoints /
 *     spendPoints, its own exactly-once key `admin-adjust:<key>`), never
 *     around it. Deductions never overdraw: points, credit and peptide credits
 *     refuse to go below zero and the whole adjustment rolls back.
 *   - Comp / extend: renewsAt moves by N days from the later of now and the
 *     current renewal; `activate` also turns a lapsed or pending membership
 *     ACTIVE (a comp). A tier change re-prices future invoices at the tier's
 *     live monthly price.
 */

export const adjustmentSchema = z
  .object({
    points: z.number().int().min(-1_000_000).max(1_000_000).optional(),
    creditCents: z.number().int().min(-10_000_000).max(10_000_000).optional(),
    peptideCredits: z.number().int().min(-100).max(100).optional(),
    tier: z.enum(PAID_TIERS).optional(),
    extendDays: z.number().int().min(-365).max(3650).optional(),
    activate: z.boolean().optional(),
    note: z.string().trim().max(2000).optional(),
    reason: z.string().trim().min(3, 'A reason is required').max(500),
  })
  .refine(
    (a) => !!(a.points || a.creditCents || a.peptideCredits || a.tier || a.extendDays || a.activate || a.note),
    'Nothing to change',
  )
export type AdjustmentInput = z.infer<typeof adjustmentSchema>

export const idemKey = z.string().regex(/^[A-Za-z0-9:_-]{8,120}$/, 'Bad request key')

export class AdjustmentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AdjustmentError'
  }
}

export interface AdjustmentResult {
  duplicate: boolean
  parts: string[]
}

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'

/**
 * Safety net: a member's adjustment is a handful of statements, but against a
 * remote database with a busy pool the 5 s default turned slow runs into
 * P2028 "transaction expired" failures.
 */
const ADJUST_TX_OPTIONS = { timeout: 30_000, maxWait: 15_000 } as const
/** Members adjusted at once in a bulk run (each its own transaction). */
const BULK_CONCURRENCY = 6

/** One member, all parts in one transaction. */
export async function applyAdjustment(args: {
  userId: string
  adminId: string | null
  adminEmail?: string | null
  key: string
  input: AdjustmentInput
  batchKey?: string
  source?: string
}): Promise<AdjustmentResult> {
  const { userId, adminId, key, input, batchKey } = args
  const first = await prisma.accountAdjustment.findFirst({ where: { key: { startsWith: `${key}:` } }, select: { id: true } })
  if (first) return { duplicate: true, parts: [] }
  const tiers = await getTierBenefits()

  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } })
      if (!user) throw new AdjustmentError('That account no longer exists.')
      const parts: string[] = []
      const record = (kind: string, amount: number, detail?: string) =>
        tx.accountAdjustment.create({
          data: { key: `${key}:${kind}`, userId, adminId, kind, amount, detail, reason: input.reason, batchKey },
        })

      if (input.points) {
        await record('POINTS', input.points)
        const common = { userId, type: 'ADJUST' as const, description: input.reason, idempotencyKey: `admin-adjust:${key}`, source: args.source ?? 'admin', tx: tx as Tx }
        if (input.points > 0) await awardPoints({ ...common, points: input.points })
        else await spendPoints({ ...common, points: -input.points })
        parts.push(`${input.points > 0 ? '+' : ''}${input.points} points`)
      }

      if (input.creditCents) {
        await record('CREDIT', input.creditCents)
        const n = input.creditCents
        let creditId: string
        if (n > 0) {
          creditId = (await tx.storeCredit.upsert({ where: { userId }, update: { balance: { increment: n } }, create: { userId, balance: n }, select: { id: true } })).id
        } else {
          const { count } = await tx.storeCredit.updateMany({ where: { userId, balance: { gte: -n } }, data: { balance: { decrement: -n } } })
          if (count !== 1) throw new AdjustmentError('The store credit balance is lower than that deduction.')
          creditId = (await tx.storeCredit.findUniqueOrThrow({ where: { userId }, select: { id: true } })).id
        }
        await tx.storeCreditTxn.create({ data: { creditId, type: 'ADMIN_GRANT', amount: n, description: input.reason } })
        parts.push(`${n > 0 ? '+' : '−'}$${(Math.abs(n) / 100).toFixed(2)} store credit`)
      }

      const needsMembership = !!(input.peptideCredits || input.tier || input.extendDays || input.activate)
      let m = needsMembership ? await tx.membership.findUnique({ where: { userId } }) : null
      if (needsMembership && !m) {
        if (!input.tier) throw new AdjustmentError('This account has no membership — choose a tier to comp one.')
        m = await tx.membership.create({
          data: {
            userId,
            tier: input.tier,
            status: 'ACTIVE',
            monthlyPriceCents: tiers[input.tier].monthlyPriceCents,
            renewsAt: new Date(Date.now() + (input.extendDays && input.extendDays > 0 ? input.extendDays : 30) * 86400e3),
            freePeptideCreditsThisPeriod: tiers[input.tier].freePeptideCreditsPerPeriod,
            paymentProvider: 'comp',
          },
        })
        await record('TIER', 0, `comp ${input.tier}`)
        parts.push(`comped ${tiers[input.tier].label}`)
      } else if (m) {
        if (input.tier && input.tier !== m.tier) {
          await record('TIER', 0, `${m.tier} → ${input.tier}`)
          m = await tx.membership.update({ where: { id: m.id }, data: { tier: input.tier, monthlyPriceCents: tiers[input.tier].monthlyPriceCents } })
          parts.push(`tier → ${tiers[input.tier].label}`)
        }
        if (input.extendDays || input.activate) {
          const now = Date.now()
          const base = Math.max(now, m.renewsAt?.getTime() ?? now)
          const days = input.extendDays ?? 0
          const renewsAt = new Date(base + days * 86400e3)
          if (renewsAt.getTime() < now) throw new AdjustmentError('That would put the renewal date in the past.')
          await record('EXTEND_DAYS', days, input.activate ? 'activate' : undefined)
          m = await tx.membership.update({
            where: { id: m.id },
            data: { renewsAt, ...(input.activate ? { status: 'ACTIVE', cancelledAt: null } : {}) },
          })
          if (days) parts.push(`${days > 0 ? '+' : ''}${days} days`)
          if (input.activate) parts.push('activated')
        }
        if (input.peptideCredits) {
          const n = input.peptideCredits
          await record('PEPTIDE_CREDITS', n)
          const next = m.freePeptideCreditsThisPeriod + n
          if (next < m.freePeptidesUsedThisPeriod) throw new AdjustmentError('That would leave fewer peptide credits than this cycle has already used.')
          // Conditional on the value just read, so a checkout redeeming a
          // credit at the same moment can't be lost.
          const { count } = await tx.membership.updateMany({
            where: { id: m.id, freePeptideCreditsThisPeriod: m.freePeptideCreditsThisPeriod, freePeptidesUsedThisPeriod: { lte: next } },
            data: { freePeptideCreditsThisPeriod: next },
          })
          if (count !== 1) throw new AdjustmentError('The member’s credits changed meanwhile — try again.')
          parts.push(`${n > 0 ? '+' : ''}${n} peptide credit${Math.abs(n) === 1 ? '' : 's'}`)
        }
      }

      if (input.note) {
        await record('NOTE', 0)
        const author = adminId ? await tx.user.findUnique({ where: { id: adminId }, select: { name: true, email: true } }) : null
        await tx.customerNote.create({
          data: { userId, authorId: adminId ?? 'system', authorName: author?.name ?? author?.email ?? 'Admin', body: `${input.note}\n\n(${input.reason})` },
        })
        parts.push('note added')
      }

      await tx.auditLog.create({
        data: {
          userId: adminId ?? undefined,
          userEmail: args.adminEmail ?? undefined,
          action: 'account.adjust',
          entityType: 'User',
          entityId: userId,
          metadata: JSON.stringify({ key, batchKey, source: args.source ?? 'admin', ...input, parts }),
        },
      })
      return { duplicate: false, parts }
    }, ADJUST_TX_OPTIONS)
  } catch (e) {
    if (isUnique(e)) return { duplicate: true, parts: [] }
    if (e instanceof InsufficientPointsError) throw new AdjustmentError('The points balance is lower than that deduction.')
    throw e
  }
}

/** ACTIVE members of these tiers (the bulk / grant audience). */
export async function tierMembers(tiers: MembershipTier[]) {
  return prisma.membership.findMany({
    where: { status: 'ACTIVE', tier: { in: tiers.filter((t) => t !== 'NONE') } },
    select: { userId: true, tier: true, user: { select: { name: true, email: true } } },
    orderBy: { createdAt: 'asc' },
  })
}

export interface BulkResult {
  preview: boolean
  count: number
  sample: Array<{ name: string | null; email: string; tier: MembershipTier }>
  applied: number
  duplicates: number
  failed: Array<{ email: string; error: string }>
}

/**
 * The same adjustment for every ACTIVE member of `tiers`. dryRun: who it
 * would reach, nothing changes. Each member is its own transaction keyed
 * `${key}:${userId}`, so re-running a half-finished batch only does the rest.
 */
export async function applyBulkAdjustment(args: {
  tiers: MembershipTier[]
  input: AdjustmentInput
  key: string
  adminId: string | null
  adminEmail?: string | null
  dryRun?: boolean
  source?: string
}): Promise<BulkResult> {
  if (args.input.tier || args.input.note) throw new AdjustmentError('Tier changes and notes are made one member at a time.')
  const members = await tierMembers(args.tiers)
  const out: BulkResult = {
    preview: !!args.dryRun,
    count: members.length,
    sample: members.slice(0, 25).map((m) => ({ name: m.user.name, email: m.user.email, tier: m.tier })),
    applied: 0,
    duplicates: 0,
    failed: [],
  }
  if (args.dryRun) return out
  // A few members at a time (each still its own transaction, keyed per
  // member): one after another, 100 members took minutes and the request
  // timed out half-way.
  for (let i = 0; i < members.length; i += BULK_CONCURRENCY) {
    await Promise.all(
      members.slice(i, i + BULK_CONCURRENCY).map(async (m) => {
        try {
          const r = await applyAdjustment({
            userId: m.userId,
            adminId: args.adminId,
            adminEmail: args.adminEmail,
            key: `${args.key}:${m.userId}`,
            input: args.input,
            batchKey: args.key,
            source: args.source,
          })
          if (r.duplicate) out.duplicates++
          else out.applied++
        } catch (e) {
          out.failed.push({ email: m.user.email, error: e instanceof AdjustmentError ? e.message : 'Failed' })
        }
      }),
    )
  }
  return out
}
