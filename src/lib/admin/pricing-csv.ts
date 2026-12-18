import type { PricingPatch, PricingRow } from './pricing-grid'
import { kitFromVial, vialFromKit } from './markup'

/**
 * The pricing sheet as CSV (dollars). Round-trips: export, edit in any
 * spreadsheet, import. Rows match on product link (slug) + size.
 * Import rule: a blank cell leaves the value alone; "-" clears it
 * (member / cost / market / wholesale only — the regular price can't be cleared).
 * Cost: supplier_cost is per vial (stored); supplier_cost_kit is per kit of
 * 10 vials (= vial × 10). On import a kit cost is used only when the vial
 * cell is blank, and becomes kit ÷ 10.
 */
export const PRICING_COLUMNS = [
  'product', 'product_link', 'size', 'sku', 'status',
  'supplier_ref', 'supplier_cost', 'supplier_cost_kit', 'market_median', 'retail_price', 'member_price', 'wholesale_price',
] as const

const dollars = (c: number | null) => (c == null ? '' : (c / 100).toFixed(2))
const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

export function pricingCsv(rows: PricingRow[]): string {
  const lines = [PRICING_COLUMNS.join(',')]
  for (const r of rows) {
    lines.push(
      [r.productName, r.slug, r.size ?? '', r.sku ?? '', r.status, r.supplierRef ?? '', dollars(r.supplierCost), dollars(r.supplierCost == null ? null : kitFromVial(r.supplierCost)), dollars(r.marketMedian), dollars(r.price), dollars(r.memberPrice), dollars(r.wholesalePrice)]
        .map((v) => esc(String(v)))
        .join(','),
    )
  }
  return lines.join('\n') + '\n'
}

export function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c.trim() !== '')) out.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim() !== '')) out.push(row)
  return out
}

const normSize = (s: string) => s.toLowerCase().replace(/\s+/g, '')

/** Money cell → cents | null (clear) | undefined (leave). Throws on garbage. */
function money(raw: string | undefined, where: string): number | null | undefined {
  const v = (raw ?? '').trim()
  if (v === '') return undefined
  if (v === '-') return null
  const n = Number(v.replace(/[$,\s]/g, ''))
  if (!Number.isFinite(n) || n < 0) throw new Error(`${where}: "${v}" is not a price`)
  return Math.round(n * 100)
}

/** The vial cell wins; a kit cell fills in only when the vial cell is blank. */
function vialCost(vial: number | null | undefined, kit: number | null | undefined): number | null | undefined {
  if (vial !== undefined) return vial
  if (kit === undefined || kit === null) return kit
  return vialFromKit(kit)
}

export interface ImportResult {
  patches: PricingPatch[]
  unmatched: string[]
  errors: string[]
}

export function csvToPatches(text: string, rows: PricingRow[]): ImportResult {
  const table = parseCsv(text)
  const result: ImportResult = { patches: [], unmatched: [], errors: [] }
  if (table.length < 2) { result.errors.push('The sheet has no rows.'); return result }
  const header = table[0].map((h) => h.trim().toLowerCase())
  const col = (name: string) => header.indexOf(name)
  if (col('product_link') < 0 || col('size') < 0) {
    result.errors.push('The sheet needs "product_link" and "size" columns (export the current sheet to start from).')
    return result
  }
  const index = new Map(rows.map((r) => [`${r.slug}|${normSize(r.size ?? '')}`, r]))
  for (let i = 1; i < table.length; i++) {
    const cells = table[i]
    const get = (name: string) => (col(name) >= 0 ? cells[col(name)] : undefined)
    const slug = (get('product_link') ?? '').trim()
    const size = (get('size') ?? '').trim()
    const row = index.get(`${slug}|${normSize(size)}`)
    const where = `Row ${i + 1} (${slug}${size ? ` ${size}` : ''})`
    if (!row) { result.unmatched.push(where); continue }
    try {
      const price = money(get('retail_price'), where)
      if (price === null) throw new Error(`${where}: the regular price can't be cleared`)
      const ref = get('supplier_ref')
      const patch: PricingPatch = {
        productId: row.productId,
        variantId: row.variantId,
        price: price === undefined ? undefined : price,
        memberPrice: money(get('member_price'), where),
        supplierCost: vialCost(money(get('supplier_cost'), where), money(get('supplier_cost_kit'), where)),
        marketMedian: money(get('market_median'), where),
        wholesalePrice: money(get('wholesale_price'), where),
        supplierRef: ref === undefined || ref.trim() === '' ? undefined : ref.trim() === '-' ? null : ref.trim(),
      }
      if (Object.entries(patch).some(([k, v]) => k !== 'productId' && k !== 'variantId' && v !== undefined)) result.patches.push(patch)
    } catch (e) {
      result.errors.push((e as Error).message)
    }
  }
  return result
}
