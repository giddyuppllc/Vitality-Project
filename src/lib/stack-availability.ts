import { getProductsBySlugs } from '@/lib/catalog'
import { getActiveStacks, type StackDef, type StackComponentDef } from '@/lib/stacks'
import { sellableVariants } from '@/lib/display-price'
import { getVolumeConfig } from '@/lib/volume-tiers'
import { EXCLUDED_CATEGORY_SLUGS } from '@/lib/bundle-discount'

/**
 * Which stacks can actually be bought right now.
 *
 * WHY
 * Stacks name products; whether those products are on sale is decided in the
 * catalogue. On 2026-11-17 two live stacks referenced products that were not
 * sold (L-Carnitine, GHK-Cu serum, EGF serum): the Weight Management and Skin
 * Renewal pages each offered ONE product while their cards promised
 * "2 peptides · 5% off" / "3 peptides · 10% off" — a discount the shopper
 * could never get from that page.
 *
 * A component counts when its product is ACTIVE and has something sellable
 * (a size priced above $0, or no sizes and a price above $0) — and, when the
 * component's size is locked, that exact size is sellable. A stack is offered
 * only when at least two components count. A PERCENT/FIXED stack is a set
 * price for the whole set, so it is offered only when EVERY component counts.
 * When the missing products come back, the stack comes back on its own.
 */
export const MIN_STACK_COMPONENTS = 2

export type ComponentProblem = 'not-sold' | 'size-not-sold'

/** productId → ids of its sellable sizes ('' = sold without sizes). */
export async function sellableIndex(stacks: StackDef[], categories?: Map<string, string | null>): Promise<Map<string, Set<string>>> {
  const slugs = [...new Set(stacks.flatMap((s) => s.components.map((c) => c.productSlug)))]
  const products = await getProductsBySlugs(slugs)
  const out = new Map<string, Set<string>>()
  for (const p of products) {
    categories?.set(p.id, p.category?.slug ?? null)
    if (p.variants.length > 0) {
      const ids = sellableVariants(p.variants).map((v) => v.id)
      if (ids.length) out.set(p.id, new Set(ids))
    } else if (p.price > 0) {
      out.set(p.id, new Set(['']))
    }
  }
  return out
}

export function componentProblem(c: Pick<StackComponentDef, 'productId' | 'variantId' | 'lockSize'>, sellable: Map<string, Set<string>>): ComponentProblem | null {
  const sizes = sellable.get(c.productId)
  if (!sizes) return 'not-sold'
  if (c.lockSize && c.variantId && !sizes.has(c.variantId)) return 'size-not-sold'
  return null
}

export function availableComponentCount(stack: StackDef, sellable: Map<string, Set<string>>): number {
  return stack.components.filter((c) => componentProblem(c, sellable) === null).length
}

/** Why a stack is not on the store, or null when it is (shown in admin). */
export function stackHiddenReason(stack: StackDef, sellable: Map<string, Set<string>>): string | null {
  if (!stack.active) return 'Switched off'
  const count = availableComponentCount(stack, sellable)
  const missing = stack.components.length - count
  if (stack.pricing !== 'VOLUME' && missing > 0) {
    return `Hidden: ${missing} component${missing === 1 ? ' is' : 's are'} not on sale, and a set price needs every component`
  }
  if (count < MIN_STACK_COMPONENTS) {
    return `Hidden: only ${count} of ${stack.components.length} component${stack.components.length === 1 ? ' is' : 's are'} on sale (a stack needs ${MIN_STACK_COMPONENTS})`
  }
  return null
}

/**
 * Stacks that can be bought, each with the number of buyable components and
 * how many of a set's units count toward the volume tiers (so a card never
 * promises a tier the cart will not give).
 */
export async function availableStacks(): Promise<{ stack: StackDef; count: number; volumeUnits: number }[]> {
  const [stacks, volume] = await Promise.all([getActiveStacks(), getVolumeConfig()])
  const categories = new Map<string, string | null>()
  const sellable = await sellableIndex(stacks, categories)
  const qualifies = (productId: string) => {
    const cat = categories.get(productId) ?? ''
    return !!cat && !(EXCLUDED_CATEGORY_SLUGS as readonly string[]).includes(cat) && volume.qualifyingCategorySlugs.includes(cat)
  }
  return stacks
    .filter((stack) => stackHiddenReason(stack, sellable) === null)
    .map((stack) => ({
      stack,
      count: availableComponentCount(stack, sellable),
      volumeUnits: stack.components
        .filter((c) => componentProblem(c, sellable) === null && qualifies(c.productId))
        .reduce((n, c) => n + c.quantity, 0),
    }))
}
