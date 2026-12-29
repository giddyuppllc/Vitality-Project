import type { StackPricing } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { cached, invalidateTags } from '@/lib/data-cache'
import { purgeEdgeHtml } from '@/lib/cloudflare-purge'
import { CATALOG_TAG } from '@/lib/catalog-cache'
import { LEGACY_STACKS } from '@/lib/stack-defaults'

/**
 * Curated stacks & bundles — edited by the owner at /admin/stacks.
 *
 * A stack lists component products (with a default size, optionally a locked
 * size, and units per set). The stack page shows the live products, so the
 * customer always sees current prices; "Add stack to cart" adds each
 * component as its own cart line. The cart engine (lib/pricing →
 * lib/stack-pricing) recognises complete sets and applies the stack's
 * pricing: VOLUME (volume tiers only), PERCENT (x% off each set) or FIXED
 * (a set costs at most the set price — a bundle).
 *
 * The database is the only source. The five stacks that used to be
 * hard-coded here are copied in once (lib/stack-defaults,
 * migrations-manual/020_admin_merch.sql).
 *
 * Same for every visitor: kept in the shared data cache under STACKS_TAG;
 * every admin write calls invalidateStacks().
 */
export const STACKS_TAG = 'stacks'
const TTL_MS = 5 * 60_000
const STALE_MS = 24 * 60 * 60_000
const BOOTSTRAP_KEY = 'stacks.bootstrapped'

export interface StackComponentDef {
  productId: string
  productSlug: string
  productName: string
  /** Default size (or the locked size when lockSize). */
  variantId: string | null
  variantName: string | null
  lockSize: boolean
  quantity: number
  blurb: string | null
  position: number
}

export interface StackDef {
  id: string
  slug: string
  name: string
  shortDesc: string
  description: string
  imageUrl: string | null
  accentClass: string | null
  pricing: StackPricing
  discountPct: number | null
  setPriceCents: number | null
  active: boolean
  sortOrder: number
  seoTitle: string | null
  seoDescription: string | null
  components: StackComponentDef[]
}

let bootstrapped: Promise<void> | null = null

/**
 * Copy the original five stacks in, once ever (guarded by a site_settings
 * flag that the SQL migration also sets). A stack the owner deletes later is
 * never brought back. Components whose product is not in the catalogue are
 * skipped.
 */
export function ensureStacksBootstrapped(): Promise<void> {
  if (!bootstrapped) {
    bootstrapped = bootstrapStacks().catch((err) => {
      bootstrapped = null
      throw err
    })
  }
  return bootstrapped
}

async function bootstrapStacks(): Promise<void> {
  const flag = await prisma.siteSetting.findUnique({ where: { key: BOOTSTRAP_KEY } })
  if (flag) return
  const slugs = [...new Set(LEGACY_STACKS.flatMap((s) => s.components.map((c) => c.productSlug)))]
  const products = await prisma.product.findMany({
    where: { slug: { in: slugs } },
    select: { id: true, slug: true, variants: { select: { id: true, name: true } } },
  })
  const bySlug = new Map(products.map((p) => [p.slug, p]))
  await prisma.$transaction(async (tx) => {
    // Claim the flag first: a concurrent bootstrap fails here and changes nothing.
    await tx.siteSetting.create({ data: { key: BOOTSTRAP_KEY, value: 'app' } })
    for (const [i, s] of LEGACY_STACKS.entries()) {
      const exists = await tx.stack.findUnique({ where: { slug: s.slug }, select: { id: true } })
      if (exists) continue
      await tx.stack.create({
        data: {
          id: `stack_${s.slug}`,
          slug: s.slug,
          name: s.name,
          shortDesc: s.shortDesc,
          description: s.description,
          accentClass: s.accentClass,
          sortOrder: i * 10,
          components: {
            create: s.components.flatMap((c, position) => {
              const p = bySlug.get(c.productSlug)
              if (!p) return []
              const v = c.defaultVariantName ? p.variants.find((x) => x.name === c.defaultVariantName) : undefined
              return [{ id: `stackc_${s.slug}_${c.productSlug}`, productId: p.id, variantId: v?.id ?? null, blurb: c.blurb, position }]
            }),
          },
        },
      })
    }
  }).catch(async (err) => {
    // Lost the race to another process: the flag exists now, nothing to do.
    if (await prisma.siteSetting.findUnique({ where: { key: BOOTSTRAP_KEY } })) return
    throw err
  })
}

async function loadAllStacks(): Promise<StackDef[]> {
  await ensureStacksBootstrapped()
  const rows = await prisma.stack.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      components: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        include: {
          product: { select: { slug: true, name: true } },
          variant: { select: { name: true } },
        },
      },
    },
  })
  return rows.map((s) => ({
    id: s.id,
    slug: s.slug,
    name: s.name,
    shortDesc: s.shortDesc,
    description: s.description,
    imageUrl: s.imageUrl,
    accentClass: s.accentClass,
    pricing: s.pricing,
    discountPct: s.discountPct,
    setPriceCents: s.setPriceCents,
    active: s.active,
    sortOrder: s.sortOrder,
    seoTitle: s.seoTitle,
    seoDescription: s.seoDescription,
    components: s.components.map((c) => ({
      productId: c.productId,
      productSlug: c.product.slug,
      productName: c.product.name,
      variantId: c.variantId,
      variantName: c.variant?.name ?? null,
      lockSize: c.lockSize,
      quantity: c.quantity,
      blurb: c.blurb,
      position: c.position,
    })),
  }))
}

/** Every stack, active or not, in display order (admin + pricing). */
export function getAllStacks(): Promise<StackDef[]> {
  // Also under the catalogue tag: a product rename / size change reloads stacks.
  return cached('stacks:all', [STACKS_TAG, CATALOG_TAG], TTL_MS, loadAllStacks, { staleMs: STALE_MS })
}

/** Stacks switched on for the store, in display order. */
export async function getActiveStacks(): Promise<StackDef[]> {
  return (await getAllStacks()).filter((s) => s.active)
}

/** An active stack by slug, or null. */
export async function getStackBySlug(slug: string): Promise<StackDef | null> {
  return (await getActiveStacks()).find((s) => s.slug === slug) ?? null
}

/** After any write to stacks (admin), and after product changes that affect them. */
export function invalidateStacks(): void {
  invalidateTags(STACKS_TAG)
  purgeEdgeHtml('stacks')
}

/** Test hook: forget that the bootstrap ran in this process. */
export function resetStacksBootstrapForTests(): void {
  bootstrapped = null
}
