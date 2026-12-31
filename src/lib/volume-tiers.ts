import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { cached, invalidateTags } from '@/lib/data-cache'
import { purgeEdgeHtml } from '@/lib/cloudflare-purge'
import { DEFAULT_VOLUME_CONFIG, type VolumeConfig } from '@/lib/bundle-discount'

/**
 * The live volume ("buy more, save more") tiers — admin: /admin/stacks →
 * Volume tiers. Stored as JSON in site_settings "pricing.volumeTiers";
 * DEFAULT_VOLUME_CONFIG until the owner saves a change. Read by the cart
 * engine (lib/pricing) and the /stacks pages, so the ladder shown is the
 * ladder charged.
 */
export const VOLUME_TIERS_KEY = 'pricing.volumeTiers'
export const VOLUME_TIERS_TAG = 'volume-tiers'
const TTL_MS = 5 * 60_000
const STALE_MS = 24 * 60 * 60_000

export const volumeConfigSchema = z.object({
  tiers: z
    .array(z.object({ atLeast: z.number().int().min(2).max(50), pct: z.number().int().min(1).max(50) }))
    .max(6)
    .refine((t) => new Set(t.map((x) => x.atLeast)).size === t.length, 'Each tier needs its own item count'),
  qualifyingCategorySlugs: z.array(z.string().min(1).max(80)).max(100),
  membersToo: z.boolean().default(false),
})

/** Tiers must rise with the count: more items never earns a smaller %. */
export function volumeConfigProblem(c: VolumeConfig): string | null {
  const sorted = [...c.tiers].sort((a, b) => a.atLeast - b.atLeast)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].pct <= sorted[i - 1].pct) return `Buying ${sorted[i].atLeast} must save more than buying ${sorted[i - 1].atLeast}.`
  }
  return null
}

async function load(): Promise<VolumeConfig> {
  const row = await prisma.siteSetting.findUnique({ where: { key: VOLUME_TIERS_KEY } })
  if (!row) return DEFAULT_VOLUME_CONFIG
  try {
    const parsed = volumeConfigSchema.safeParse(JSON.parse(row.value))
    return parsed.success ? parsed.data : DEFAULT_VOLUME_CONFIG
  } catch {
    return DEFAULT_VOLUME_CONFIG
  }
}

export function getVolumeConfig(): Promise<VolumeConfig> {
  return cached('volume-tiers', [VOLUME_TIERS_TAG], TTL_MS, load, { staleMs: STALE_MS })
}

export async function saveVolumeConfig(c: VolumeConfig): Promise<VolumeConfig> {
  const value = JSON.stringify({
    tiers: [...c.tiers].sort((a, b) => a.atLeast - b.atLeast),
    qualifyingCategorySlugs: [...new Set(c.qualifyingCategorySlugs)].sort(),
    membersToo: !!c.membersToo,
  })
  await prisma.siteSetting.upsert({ where: { key: VOLUME_TIERS_KEY }, update: { value }, create: { key: VOLUME_TIERS_KEY, value } })
  invalidateTags(VOLUME_TIERS_TAG)
  purgeEdgeHtml('volume-tiers')
  return load()
}

/** Ladder rungs for display, fewest items first. */
export function ladder(c: VolumeConfig): Array<{ count: number; pct: number; label: string; top: boolean }> {
  const sorted = [...c.tiers].sort((a, b) => a.atLeast - b.atLeast)
  return sorted.map((t, i) => ({ count: t.atLeast, pct: t.pct, label: `${t.pct}% off`, top: i === sorted.length - 1 }))
}
