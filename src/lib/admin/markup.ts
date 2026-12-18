/**
 * Pricing-sheet math (admin only; pure, so the sheet and the tests share it).
 * All money in cents.
 *
 *   cost per vial   ProductEconomics.supplierCost — the stored source of truth
 *   cost per kit    a kit is KIT_SIZE vials: kit = vial × 10 (never stored)
 *   markup %        (price − cost) / cost × 100
 *   margin %        (price − cost) / price × 100
 */
export const KIT_SIZE = 10

/** Markup presets offered in the sheet's dropdowns (percent over cost). */
export const MARKUP_PRESETS = [50, 75, 100, 150, 200, 250, 300] as const

export type Rounding = '99' | '00' | 'none'

export const kitFromVial = (vialCents: number) => vialCents * KIT_SIZE
/** Vial cost from a kit cost, to the nearest cent. */
export const vialFromKit = (kitCents: number) => Math.round(kitCents / KIT_SIZE)

/**
 * A retail ending: '99' → the nearest $X.99 (never below $0.99), '00' → the
 * nearest whole dollar (never below $1), 'none' → the nearest cent.
 */
export function roundRetail(cents: number, rounding: Rounding): number {
  if (!Number.isFinite(cents) || cents <= 0) return 0
  if (rounding === 'none') return Math.round(cents)
  const dollars = Math.max(1, Math.round(cents / 100))
  return rounding === '99' ? dollars * 100 - 1 : dollars * 100
}

/** The price for `markupPct` over `costCents`, with a retail ending. */
export function priceFromMarkup(costCents: number, markupPct: number, rounding: Rounding = 'none'): number {
  if (!(costCents > 0) || !Number.isFinite(markupPct)) return 0
  return roundRetail(costCents * (1 + markupPct / 100), rounding)
}

/** Markup % of price over cost (one decimal), or null without a cost. */
export function markupOf(priceCents: number | null | undefined, costCents: number | null | undefined): number | null {
  if (priceCents == null || priceCents <= 0 || costCents == null || costCents <= 0) return null
  return Math.round(((priceCents - costCents) / costCents) * 1000) / 10
}

/** Margin % of price (one decimal), or null. */
export function marginOf(priceCents: number | null | undefined, costCents: number | null | undefined): number | null {
  if (priceCents == null || priceCents <= 0 || costCents == null) return null
  return Math.round(((priceCents - costCents) / priceCents) * 1000) / 10
}

export function profitOf(priceCents: number | null | undefined, costCents: number | null | undefined): number | null {
  if (priceCents == null || priceCents <= 0 || costCents == null) return null
  return priceCents - costCents
}

/** Whole % a price is below retail (member / wholesale vs regular), or null. */
export function pctOff(priceCents: number | null | undefined, retailCents: number | null | undefined): number | null {
  if (priceCents == null || retailCents == null || retailCents <= 0 || priceCents <= 0) return null
  return Math.round((1 - priceCents / retailCents) * 1000) / 10
}

/** A price is below cost (sold at a loss). */
export const belowCost = (priceCents: number | null | undefined, costCents: number | null | undefined) =>
  priceCents != null && priceCents > 0 && costCents != null && costCents > 0 && priceCents < costCents

/** Step a markup: ±1 on a click, ±5 with shift. Never below −99%. */
export function stepMarkup(current: number | null, direction: 1 | -1, big = false): number {
  const base = current == null ? 100 : Math.round(current)
  return Math.max(-99, base + direction * (big ? 5 : 1))
}

/** "member = X% below retail": the member price, to the cent (or with a retail ending). */
export function belowRetail(retailCents: number, pctBelow: number, rounding: Rounding = 'none'): number {
  if (!(retailCents > 0)) return 0
  return roundRetail(retailCents * (1 - pctBelow / 100), rounding)
}
