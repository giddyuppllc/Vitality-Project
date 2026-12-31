/**
 * Food library CSV — import and export. Pure.
 *
 * Columns (header row required, any order, case-insensitive):
 *   name, brand, servingSize, servingUnit, kcal, protein, carbs, fat, fiber, tags
 * `tags` are separated by "|" or ";". Blank brand / fiber / tags are fine.
 */

export const FOOD_CSV_COLUMNS = ['name', 'brand', 'servingSize', 'servingUnit', 'kcal', 'protein', 'carbs', 'fat', 'fiber', 'tags'] as const

export interface CsvFood {
  name: string
  brand: string | null
  servingSize: number
  servingUnit: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber: number | null
  tags: string[]
}

/** RFC-4180-ish: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
      continue
    }
    if (c === '"' && field === '') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''))
}

const cell = (v: string | number | null | undefined) => {
  const s = v == null ? '' : String(v)
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function foodsToCsv(foods: CsvFood[]): string {
  const lines = [FOOD_CSV_COLUMNS.join(',')]
  for (const f of foods) {
    lines.push([f.name, f.brand, f.servingSize, f.servingUnit, f.kcal, f.protein, f.carbs, f.fat, f.fiber, f.tags.join('|')].map(cell).join(','))
  }
  return lines.join('\r\n') + '\r\n'
}

export interface CsvImportResult {
  foods: CsvFood[]
  errors: { line: number; error: string }[]
}

const MAX = { kcal: 20_000, grams: 2_000, serving: 100_000 }

function numCell(raw: string | undefined, field: string, max: number, required: boolean): number | null | string {
  const v = (raw ?? '').trim()
  if (v === '') return required ? `${field} is required` : null
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return `${field} must be a number ≥ 0`
  if (n > max) return `${field} is too large`
  return n
}

export function parseFoodCsv(text: string, maxRows = 2000): CsvImportResult {
  const rows = parseCsv(text)
  const errors: CsvImportResult['errors'] = []
  if (!rows.length) return { foods: [], errors: [{ line: 1, error: 'The file is empty' }] }
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s_]/g, ''))
  const col = (name: string) => header.indexOf(name.toLowerCase())
  if (col('name') < 0) return { foods: [], errors: [{ line: 1, error: 'The header row needs a "name" column' }] }
  const foods: CsvFood[] = []
  const body = rows.slice(1)
  if (body.length > maxRows) errors.push({ line: maxRows + 2, error: `Only the first ${maxRows} rows were read` })
  body.slice(0, maxRows).forEach((r, i) => {
    const line = i + 2
    const get = (name: string) => (col(name) >= 0 ? r[col(name)] : undefined)
    const name = (get('name') ?? '').trim().slice(0, 160)
    if (!name) {
      errors.push({ line, error: 'name is required' })
      return
    }
    const nums: Record<string, number | null> = {}
    const specs: [string, number, boolean][] = [
      ['servingSize', MAX.serving, false],
      ['kcal', MAX.kcal, true],
      ['protein', MAX.grams, false],
      ['carbs', MAX.grams, false],
      ['fat', MAX.grams, false],
      ['fiber', MAX.grams, false],
    ]
    for (const [f, max, req] of specs) {
      const v = numCell(get(f), f, max, req)
      if (typeof v === 'string') {
        errors.push({ line, error: v })
        return
      }
      nums[f] = v
    }
    const tags = (get('tags') ?? '')
      .split(/[|;]/)
      .map((t) => t.trim().toLowerCase().slice(0, 40))
      .filter(Boolean)
    foods.push({
      name,
      brand: (get('brand') ?? '').trim().slice(0, 120) || null,
      servingSize: nums.servingSize && nums.servingSize > 0 ? nums.servingSize : 1,
      servingUnit: (get('servingUnit') ?? '').trim().slice(0, 40) || 'serving',
      kcal: nums.kcal ?? 0,
      protein: nums.protein ?? 0,
      carbs: nums.carbs ?? 0,
      fat: nums.fat ?? 0,
      fiber: nums.fiber,
      tags: [...new Set(tags)].slice(0, 20),
    })
  })
  return { foods, errors }
}
