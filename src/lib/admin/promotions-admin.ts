import type { MembershipTier, Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { PAID_TIERS } from '@/lib/membership-tiers'
import { MAX_PROMO_PCT, invalidatePromotions, isLive, reaches } from '@/lib/promotions'
import { AdjustmentError, applyBulkAdjustment, type BulkResult } from './account-adjust'

/** Admin create/update/grant for promotions (rules: lib/promotions.ts). */

const item = z.object({
  productId: z.string().min(1),
  variantId: z.string().min(1).nullable(),
  priceCents: z.number().int().min(1).max(10_000_000),
})

export const promotionSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    kind: z.enum(['PERCENT_OFF', 'FIXED_PRICE', 'BONUS_POINTS', 'GRANT', 'FREE_SHIPPING']),
    audience: z.enum(['EVERYONE', 'MEMBERS', 'TIERS']),
    tiers: z.array(z.enum(PAID_TIERS)).max(3).default([]),
    percentOff: z.number().int().min(1).max(MAX_PROMO_PCT).nullable().optional(),
    pointsMultiplierPct: z.number().int().min(101).max(1000).nullable().optional(),
    grantPoints: z.number().int().min(0).max(1_000_000).nullable().optional(),
    grantCreditCents: z.number().int().min(0).max(1_000_000).nullable().optional(),
    grantPeptideCredits: z.number().int().min(0).max(20).nullable().optional(),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    active: z.boolean().default(true),
    priority: z.number().int().min(-100).max(100).default(0),
    stackable: z.boolean().default(false),
    /** Store-wide banner while live (EVERYONE promos only); empty = no banner. */
    bannerText: z.string().trim().max(140).nullish(),
    items: z.array(item).max(500).default([]),
  })
  .superRefine((p, ctx) => {
    const bad = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message })
    if (p.endsAt <= p.startsAt) bad('The end must be after the start.')
    if (p.audience === 'TIERS' && p.tiers.length === 0) bad('Pick at least one tier.')
    if (p.kind === 'PERCENT_OFF' && !p.percentOff) bad('Enter the extra % off.')
    if (p.kind === 'BONUS_POINTS' && !p.pointsMultiplierPct) bad('Enter the points multiplier (e.g. 200 = 2×).')
    if (p.kind === 'FIXED_PRICE' && p.items.length === 0) bad('Add at least one product or size with its price.')
    if (p.bannerText && p.audience !== 'EVERYONE') bad('A store banner is shown to every visitor, so it is only for promotions open to everyone.')
    if (p.bannerText && p.kind === 'GRANT') bad('A one-time grant has no store banner.')
    if (p.kind === 'GRANT' && !p.grantPoints && !p.grantCreditCents && !p.grantPeptideCredits) bad('Enter points, store credit or peptide credits to grant.')
  })
export type PromotionInput = z.infer<typeof promotionSchema>

function data(p: PromotionInput) {
  // Only the fields of the chosen kind are kept, so a promo never carries a
  // stale number from another kind.
  return {
    name: p.name,
    kind: p.kind,
    audience: p.audience,
    tiers: p.audience === 'TIERS' ? p.tiers : [],
    percentOff: p.kind === 'PERCENT_OFF' ? (p.percentOff ?? null) : null,
    pointsMultiplierPct: p.kind === 'BONUS_POINTS' ? (p.pointsMultiplierPct ?? null) : null,
    grantPoints: p.kind === 'GRANT' ? p.grantPoints || null : null,
    grantCreditCents: p.kind === 'GRANT' ? p.grantCreditCents || null : null,
    grantPeptideCredits: p.kind === 'GRANT' ? p.grantPeptideCredits || null : null,
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    active: p.active,
    priority: p.priority,
    stackable: p.stackable,
    bannerText: p.bannerText || null,
  } satisfies Prisma.PromotionUncheckedCreateInput
}

async function checkItems(items: PromotionInput['items']) {
  for (const it of items) {
    const prod = await prisma.product.findUnique({ where: { id: it.productId }, select: { name: true, variants: { select: { id: true } } } })
    if (!prod) throw new AdjustmentError('A product in the promotion no longer exists.')
    if (it.variantId && !prod.variants.some((v) => v.id === it.variantId)) throw new AdjustmentError(`${prod.name}: that size no longer exists.`)
  }
}

const itemRows = (items: PromotionInput['items']) =>
  items.map((it) => ({ productId: it.productId, variantKey: it.variantId ?? '', priceCents: it.priceCents }))

export async function createPromotion(p: PromotionInput, adminId: string | null) {
  if (p.kind === 'FIXED_PRICE') await checkItems(p.items)
  const row = await prisma.promotion.create({
    data: { ...data(p), createdById: adminId, items: p.kind === 'FIXED_PRICE' ? { create: itemRows(p.items) } : undefined },
    include: { items: true },
  })
  invalidatePromotions()
  return row
}

export async function updatePromotion(id: string, p: PromotionInput) {
  if (p.kind === 'FIXED_PRICE') await checkItems(p.items)
  const row = await prisma.$transaction(async (tx) => {
    await tx.promotionItem.deleteMany({ where: { promotionId: id } })
    return tx.promotion.update({
      where: { id },
      data: { ...data(p), items: p.kind === 'FIXED_PRICE' ? { create: itemRows(p.items) } : undefined },
      include: { items: true },
    })
  })
  invalidatePromotions()
  return row
}

/** Who a promo reaches right now: ACTIVE members by tier, and whether guests too. */
export async function promotionReach(p: { audience: 'EVERYONE' | 'MEMBERS' | 'TIERS'; tiers: MembershipTier[] }) {
  const counts = await prisma.membership.groupBy({ by: ['tier'], where: { status: 'ACTIVE', tier: { not: 'NONE' } }, _count: { _all: true } })
  const byTier = Object.fromEntries(PAID_TIERS.map((t) => [t, 0])) as Record<(typeof PAID_TIERS)[number], number>
  for (const c of counts) if (c.tier !== 'NONE') byTier[c.tier] = c._count._all
  const tiers = PAID_TIERS.filter((t) => reaches(p, t))
  return {
    everyone: p.audience === 'EVERYONE',
    tiers,
    members: tiers.reduce((s, t) => s + byTier[t], 0),
    byTier,
  }
}

/**
 * Run a GRANT promo: every ACTIVE member it reaches gets the grant once, ever
 * (key promo:<id>:<user> → re-running only reaches members who joined since).
 * Only while the promo is live. dryRun = preview of who.
 */
export async function runPromotionGrant(id: string, opts: { adminId: string | null; adminEmail?: string | null; dryRun: boolean }): Promise<BulkResult> {
  const p = await prisma.promotion.findUnique({ where: { id } })
  if (!p || p.kind !== 'GRANT') throw new AdjustmentError('Not a grant promotion.')
  if (!isLive(p)) throw new AdjustmentError('The promotion is not live (check active, start and end).')
  const tiers = PAID_TIERS.filter((t) => reaches(p, t))
  const result = await applyBulkAdjustment({
    tiers,
    key: `promo:${p.id}`,
    adminId: opts.adminId,
    adminEmail: opts.adminEmail,
    dryRun: opts.dryRun,
    source: `promo:${p.id}`,
    input: {
      points: p.grantPoints ?? undefined,
      creditCents: p.grantCreditCents ?? undefined,
      peptideCredits: p.grantPeptideCredits ?? undefined,
      reason: `Promotion: ${p.name}`,
    },
  })
  if (!opts.dryRun) await prisma.promotion.update({ where: { id }, data: { grantedAt: new Date() } })
  return result
}
