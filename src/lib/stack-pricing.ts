import type { StackPricing } from '@prisma/client'

/**
 * Stack & bundle set pricing — pure, used by the cart engine (lib/pricing
 * computeCartTotal), so the cart, both checkouts, the discount preview and
 * the Zelle invoice all charge the same amount.
 *
 * A cart holds ordinary lines; a stack's "Add to cart" adds each component
 * as its own line, and a shopper who adds the same products one by one gets
 * the same price. A SET is one of each component (× its units per set),
 * taken from the units the shopper actually pays for (units a member's free
 * peptide credit already covers are not used).
 *
 *   VOLUME   no set price; nothing here (the volume tiers apply as usual)
 *   PERCENT  discountPct off what the shopper pays for the set's units
 *            (after member pricing and promotions)
 *   FIXED    the set costs at most setPriceCents. Every component has a
 *            locked size. When member pricing / promos already make the set
 *            cheaper, there is nothing more to take off.
 *
 * Units used in a PERCENT/FIXED set are returned in `consumed` and do not
 * also count toward the volume tiers. Stacks are tried in display order;
 * a unit is used by one set at most. When one component can be filled from
 * several lines (two sizes of the same product), the dearest units are used
 * first. Discount codes still apply on top at checkout.
 */
export const MAX_STACK_PCT = 90
const MAX_SETS = 100

export interface StackDeal {
  id: string
  slug: string
  name: string
  pricing: StackPricing
  discountPct: number | null
  setPriceCents: number | null
  components: Array<{ productId: string; variantId: string | null; lockSize: boolean; quantity: number }>
}

export interface StackLine {
  productId: string
  variantId: string | null
  /** Units the shopper pays for on this line. */
  paidUnits: number
  /** What the shopper pays per unit after member pricing + promos, in cents. */
  payUnitCents: number
}

export interface AppliedStack {
  stackId: string
  slug: string
  name: string
  sets: number
  discountCents: number
}

export interface StackSetsResult {
  discountCents: number
  applied: AppliedStack[]
  /** Units of each line (same index as the input) used by a set. */
  consumed: number[]
}

/** Is this deal well-formed enough to price? (Admin validation enforces the same.) */
export function dealIsPriceable(d: StackDeal): boolean {
  if (d.components.length < 2) return false
  if (d.components.some((c) => !(c.quantity >= 1))) return false
  if (d.pricing === 'PERCENT') return d.discountPct != null && d.discountPct >= 1 && d.discountPct <= MAX_STACK_PCT
  if (d.pricing === 'FIXED') {
    return d.setPriceCents != null && d.setPriceCents > 0 && d.components.every((c) => c.lockSize && !!c.variantId)
  }
  return false
}

export function priceStackSets(lines: StackLine[], deals: StackDeal[]): StackSetsResult {
  const remaining = lines.map((l) => Math.max(0, Math.floor(l.paidUnits)))
  const consumed = lines.map(() => 0)
  const applied: AppliedStack[] = []
  let total = 0

  for (const deal of deals) {
    if (!dealIsPriceable(deal)) continue
    let sets = 0
    let dealCents = 0
    while (sets < MAX_SETS) {
      // Try to take one full set from what is left.
      const take: Array<{ line: number; units: number }> = []
      let ok = true
      const left = [...remaining]
      for (const c of deal.components) {
        let need = c.quantity
        const candidates = lines
          .map((l, i) => ({ l, i }))
          .filter(({ l, i }) => left[i] > 0 && l.productId === c.productId && (!c.lockSize || l.variantId === c.variantId))
          .sort((a, b) => b.l.payUnitCents - a.l.payUnitCents || a.i - b.i)
        for (const { i } of candidates) {
          if (need <= 0) break
          const n = Math.min(need, left[i])
          left[i] -= n
          need -= n
          take.push({ line: i, units: n })
        }
        if (need > 0) {
          ok = false
          break
        }
      }
      if (!ok) break
      const setValue = take.reduce((s, t) => s + lines[t.line].payUnitCents * t.units, 0)
      const off =
        deal.pricing === 'PERCENT'
          ? Math.round(setValue * (Math.min(MAX_STACK_PCT, deal.discountPct ?? 0) / 100))
          : Math.max(0, setValue - (deal.setPriceCents ?? setValue))
      // Nothing to take off (member pricing already beats the set price):
      // leave the units free for the volume tiers.
      if (off <= 0) break
      for (const t of take) {
        remaining[t.line] -= t.units
        consumed[t.line] += t.units
      }
      sets += 1
      dealCents += off
    }
    if (sets > 0) {
      applied.push({ stackId: deal.id, slug: deal.slug, name: deal.name, sets, discountCents: dealCents })
      total += dealCents
    }
  }
  return { discountCents: total, applied, consumed }
}

/** What one set costs a shopper at these unit prices (the stack page's preview). */
export function previewSetPrice(
  deal: Pick<StackDeal, 'pricing' | 'discountPct' | 'setPriceCents'>,
  setValueCents: number,
): { payCents: number; offCents: number } {
  if (deal.pricing === 'PERCENT' && deal.discountPct && deal.discountPct > 0) {
    const off = Math.round(setValueCents * (Math.min(MAX_STACK_PCT, deal.discountPct) / 100))
    return { payCents: setValueCents - off, offCents: off }
  }
  if (deal.pricing === 'FIXED' && deal.setPriceCents && deal.setPriceCents > 0) {
    const off = Math.max(0, setValueCents - deal.setPriceCents)
    return { payCents: setValueCents - off, offCents: off }
  }
  return { payCents: setValueCents, offCents: 0 }
}
