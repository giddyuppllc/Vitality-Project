import type { MembershipTier } from '@prisma/client'
import type { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVipApi, vipJson, type VipViewer } from '@/lib/vip/access'

/**
 * Which membership levels include custom nutrition planning + tracking.
 * Stored in site_settings as a comma list (`vip.nutrition.tiers`), edited at
 * /admin/vip/nutrition. A missing row = the default (Vital Elite only). An
 * explicit empty value switches the feature off for every level. Admins
 * always have access (to preview what members see).
 */

export const NUTRITION_TIERS_KEY = 'vip.nutrition.tiers'
export const NUTRITION_LEVELS = ['CLUB', 'PLUS', 'PREMIUM'] as const
export type NutritionLevel = (typeof NUTRITION_LEVELS)[number]
export const NUTRITION_TIERS_DEFAULT: NutritionLevel[] = ['PREMIUM']

export function parseNutritionTiers(raw: string | null | undefined): NutritionLevel[] {
  if (raw == null) return [...NUTRITION_TIERS_DEFAULT]
  const set = new Set(raw.split(',').map((s) => s.trim().toUpperCase()))
  return NUTRITION_LEVELS.filter((t) => set.has(t))
}

export async function getNutritionTiers(): Promise<NutritionLevel[]> {
  const row = await prisma.siteSetting.findUnique({ where: { key: NUTRITION_TIERS_KEY } })
  return parseNutritionTiers(row?.value)
}

export async function setNutritionTiers(tiers: NutritionLevel[]): Promise<NutritionLevel[]> {
  const clean = NUTRITION_LEVELS.filter((t) => tiers.includes(t))
  const value = clean.join(',')
  await prisma.siteSetting.upsert({ where: { key: NUTRITION_TIERS_KEY }, update: { value }, create: { key: NUTRITION_TIERS_KEY, value } })
  return clean
}

export function nutritionOpen(tiers: NutritionLevel[], tier: MembershipTier, isAdmin = false): boolean {
  if (isAdmin) return true
  return tier !== 'NONE' && (tiers as string[]).includes(tier)
}

/** The lowest level that includes nutrition (for the upgrade card), or null when none does. */
export function lowestNutritionTier(tiers: NutritionLevel[]): NutritionLevel | null {
  return NUTRITION_LEVELS.find((t) => tiers.includes(t)) ?? null
}

export async function nutritionAccess(viewer: Pick<VipViewer, 'tier' | 'isAdmin'>) {
  const tiers = await getNutritionTiers()
  return { tiers, open: nutritionOpen(tiers, viewer.tier, viewer.isAdmin), lowest: lowestNutritionTier(tiers) }
}

/** API gate: an active member whose level includes nutrition. */
export async function requireNutritionApi(): Promise<{ viewer: VipViewer; response?: undefined } | { viewer?: undefined; response: NextResponse }> {
  const gate = await requireVipApi('member')
  if (gate.response) return gate
  const access = await nutritionAccess(gate.viewer)
  if (!access.open) return { response: vipJson({ error: 'nutrition_not_included' }, { status: 403 }) }
  return { viewer: gate.viewer }
}
