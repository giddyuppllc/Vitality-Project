/**
 * Typo-tolerant product search over the (small) active catalogue, in memory.
 *
 * Pure functions — no database. lib/catalog.ts feeds it the cached catalogue
 * snapshot (public fields only) and the store search page, the /products grid
 * search and the type-ahead API all rank through rankProducts().
 *
 * How a product scores, per query word, best field wins:
 *   exact word 1.0 · word starts with it 0.85 · close typo 0.55–0.7
 *   (Damerau–Levenshtein: 1 edit from 4 letters, 2 from 8; never on numbers)
 * weighted by field (name > SKU > tags > category > sizes > short text >
 * description). "bpc157", "bpc 157" and "BPC-157" all match one another
 * (compact forms), and a short synonym list maps common shorthand onto words
 * that appear in real product names (it can only ever find real products).
 */

export interface SearchDoc {
  id: string
  name: string
  sku?: string | null
  tags?: string[] | null
  category?: string | null
  shortDesc?: string | null
  description?: string | null
  sizes?: { name: string; sku?: string | null }[]
  featured?: boolean
}

export interface RankedHit {
  id: string
  score: number
  /** True when every query word matched only through a typo correction. */
  fuzzyOnly: boolean
}

export interface RankResult {
  hits: RankedHit[]
  /** No hit matched without typo correction (or there are no hits). */
  weak: boolean
  /** A corrected query built from real catalogue words, when the query looks misspelt. */
  didYouMean: string | null
}

/**
 * Shorthand → words in real product names. Only used to widen a query; a
 * target that isn't in the catalogue simply matches nothing.
 */
export const SEARCH_SYNONYMS: Record<string, string> = {
  tb4: 'tb 500',
  thymosin: 'tb 500',
  mt1: 'melanotan 1',
  mt2: 'melanotan 2',
  bac: 'bacteriostatic water',
  bw: 'bacteriostatic water',
  epitalon: 'epithalon',
  gsh: 'glutathione',
  ghkcu: 'ghk cu',
  nadplus: 'nad plus',
  syringe: 'syringes',
  swab: 'swabs',
}

const DIACRITICS = /[̀-ͯ]/g

export function normalize(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(DIACRITICS, '')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Words, plus letter/number halves ("bpc157" → bpc157, bpc, 157). */
export function tokenize(s: string | null | undefined): string[] {
  const out: string[] = []
  for (const w of normalize(s).split(' ')) {
    if (!w) continue
    out.push(w)
    const parts = w.match(/[a-z]+|[0-9]+/g)
    if (parts && parts.length > 1) out.push(...parts)
  }
  return out
}

const compact = (s: string | null | undefined) => normalize(s).replace(/ /g, '')
const isNumeric = (t: string) => /^[0-9]+$/.test(t)

/** Damerau–Levenshtein (optimal string alignment), bailing out above `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  const prev2 = new Array<number>(b.length + 1).fill(0)
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1)
      cur[j] = v
      if (v < rowMin) rowMin = v
    }
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j]
    prev = cur
    if (rowMin > max) return max + 1
  }
  return prev[b.length]
}

const maxEdits = (len: number) => (len >= 8 ? 2 : len >= 4 ? 1 : 0)

/** How well one query word matches one document word (0 = not at all). */
function wordScore(q: string, d: string, allowFuzzy: boolean, minPrefix = 2): { s: number; fuzzy: boolean } {
  if (q === d) return { s: 1, fuzzy: false }
  if (d.startsWith(q) && (q.length >= minPrefix || isNumeric(q))) return { s: isNumeric(q) ? 0.6 : 0.85, fuzzy: false }
  if (!allowFuzzy || isNumeric(q) || isNumeric(d)) return { s: 0, fuzzy: false }
  const m = maxEdits(q.length)
  if (m === 0) return { s: 0, fuzzy: false }
  // A typo in a whole word, or in the start of a longer one ("retatru" → retatrutide).
  let dist = editDistance(q, d, m)
  if (dist > m && d.length > q.length) dist = Math.min(editDistance(q, d.slice(0, q.length), m), editDistance(q, d.slice(0, q.length + 1), m))
  if (dist > m) return { s: 0, fuzzy: false }
  return { s: dist === 1 ? 0.7 : 0.55, fuzzy: true }
}

interface Field {
  words: string[]
  weight: number
  fuzzy: boolean
  /** Shortest query word that may match as a prefix here (long text needs more). */
  minPrefix?: number
  /** Shortest query word looked for here at all ("in", "of" in a description match nothing). */
  minWord?: number
}

interface IndexedDoc {
  doc: SearchDoc
  fields: Field[]
  compactName: string
  compactSkus: string[]
  normName: string
}

const uniq = <T,>(xs: T[]) => [...new Set(xs)]

/** Adjacent word pairs joined ("bpc","157" → "bpc157") so a compact query matches a spaced name. */
function withPairs(words: string[]): string[] {
  const out = [...words]
  for (let i = 0; i + 1 < words.length; i++) out.push(words[i] + words[i + 1])
  return out
}

export function indexDocs(docs: SearchDoc[]): IndexedDoc[] {
  return docs.map((doc) => {
    const nameWords = normalize(doc.name).split(' ').filter(Boolean)
    const sizeText = (doc.sizes ?? []).map((s) => `${s.name} ${s.sku ?? ''}`).join(' ')
    return {
      doc,
      fields: [
        { words: uniq([...tokenize(doc.name), ...withPairs(nameWords)]), weight: 1, fuzzy: true },
        { words: uniq(tokenize(doc.sku)), weight: 0.9, fuzzy: false },
        { words: uniq((doc.tags ?? []).flatMap((t) => tokenize(t))), weight: 0.8, fuzzy: true },
        { words: uniq(tokenize(doc.category)), weight: 0.6, fuzzy: true },
        { words: uniq(tokenize(sizeText)), weight: 0.5, fuzzy: false },
        { words: uniq(tokenize(doc.shortDesc)), weight: 0.35, fuzzy: false, minPrefix: 4, minWord: 3 },
        { words: uniq(tokenize(doc.description)), weight: 0.2, fuzzy: false, minPrefix: 4, minWord: 3 },
      ],
      compactName: compact(doc.name),
      compactSkus: [doc.sku, ...(doc.sizes ?? []).map((s) => s.sku)].map(compact).filter(Boolean),
      normName: normalize(doc.name),
    }
  })
}

function scoreDoc(ix: IndexedDoc, qWords: string[], qCompact: string, qNorm: string) {
  let total = 0
  let matched = 0
  let exactWords = 0
  for (const q of qWords) {
    let best = 0
    let bestFuzzy = false
    for (const f of ix.fields) {
      if (f.minWord && q.length < f.minWord && !isNumeric(q)) continue
      for (const d of f.words) {
        const r = wordScore(q, d, f.fuzzy, f.minPrefix)
        const s = r.s * f.weight
        if (s > best || (s === best && !r.fuzzy && bestFuzzy)) {
          best = s
          bestFuzzy = r.fuzzy
        }
      }
    }
    if (best > 0) {
      matched += 1
      total += best * 10
      if (!bestFuzzy) exactWords += 1
    }
  }
  let bonus = 0
  let phrase = false
  if (qCompact.length >= 2) {
    if (ix.compactName === qCompact) bonus += 20
    else if (ix.compactName.startsWith(qCompact)) bonus += 14
    else if (qCompact.length >= 3 && ix.compactName.includes(qCompact)) bonus += 10
    if (ix.compactSkus.some((s) => s === qCompact || (qCompact.length >= 4 && s.includes(qCompact)))) bonus += 12
    phrase = bonus > 0
  }
  if (qNorm && ix.normName.startsWith(qNorm)) bonus += 4
  return { total: total + bonus, matched, exactWords, phrase }
}

/** Every word must match, except one stray word in a query of three or more. */
const enoughWords = (matched: number, n: number) => matched >= (n >= 3 ? n - 1 : n)

function rankOnce(index: IndexedDoc[], query: string) {
  const qNorm = normalize(query)
  const qWords = uniq(qNorm.split(' ').filter(Boolean))
  const qCompact = qNorm.replace(/ /g, '')
  const out = new Map<string, RankedHit>()
  if (qWords.length === 0) return out
  for (const ix of index) {
    const r = scoreDoc(ix, qWords, qCompact, qNorm)
    if (!(r.phrase || enoughWords(r.matched, qWords.length))) continue
    if (r.total <= 0) continue
    out.set(ix.doc.id, { id: ix.doc.id, score: r.total, fuzzyOnly: !r.phrase && r.exactWords === 0 })
  }
  return out
}

/** The query with each shorthand word replaced by its synonym, when any applies. */
export function expandSynonyms(query: string): string | null {
  const words = normalize(query).split(' ').filter(Boolean)
  let changed = false
  const out = words.map((w) => {
    const s = SEARCH_SYNONYMS[w]
    if (s) changed = true
    return s ?? w
  })
  const whole = SEARCH_SYNONYMS[normalize(query).replace(/ /g, '')]
  if (!changed && whole) return whole
  return changed ? out.join(' ') : null
}

/**
 * A corrected query, word by word, from the catalogue's own vocabulary (name,
 * tag and category words). Null when nothing looks misspelt.
 */
export function suggestCorrection(index: IndexedDoc[], query: string): string | null {
  const display = new Map<string, string>()
  for (const ix of index) {
    for (const raw of [ix.doc.name, ix.doc.category ?? '', ...(ix.doc.tags ?? [])]) {
      for (const piece of raw.split(/[\s/,()]+/)) {
        const n = normalize(piece)
        if (n.length >= 3 && !isNumeric(n) && !n.includes(' ') && !display.has(n)) display.set(n, piece.replace(/[.,;:]+$/, ''))
      }
    }
  }
  const vocab = [...display.keys()]
  const words = normalize(query).split(' ').filter(Boolean)
  let changed = false
  const fixed = words.map((w) => {
    if (isNumeric(w) || w.length < 3 || display.has(w) || vocab.some((v) => v.startsWith(w))) return display.get(w) ?? w
    const m = Math.max(1, maxEdits(w.length))
    let best: string | null = null
    let bestD = m + 1
    for (const v of vocab) {
      const d = Math.min(editDistance(w, v, m), v.length > w.length ? editDistance(w, v.slice(0, w.length), m) : m + 1)
      if (d < bestD || (d === bestD && best && v.length < best.length)) {
        best = v
        bestD = d
      }
    }
    if (best && bestD <= m) {
      changed = true
      return display.get(best) ?? best
    }
    return w
  })
  return changed ? fixed.join(' ') : null
}

/** Rank the catalogue for a free-text query. */
export function rankProducts(docs: SearchDoc[], query: string, index = indexDocs(docs)): RankResult {
  const q = query.trim().slice(0, 100)
  if (!normalize(q)) return { hits: [], weak: true, didYouMean: null }
  const hits = rankOnce(index, q)
  const syn = expandSynonyms(q)
  if (syn) {
    for (const h of rankOnce(index, syn).values()) {
      const cur = hits.get(h.id)
      // A synonym hit counts as a real match (it is a known name for the product).
      const viaSyn = { ...h, fuzzyOnly: false }
      if (!cur || cur.score < viaSyn.score) hits.set(h.id, viaSyn)
    }
  }
  const featured = new Map(docs.map((d) => [d.id, !!d.featured]))
  const names = new Map(docs.map((d) => [d.id, d.name]))
  const list = [...hits.values()].sort(
    (a, b) =>
      Number(a.fuzzyOnly) - Number(b.fuzzyOnly) ||
      b.score - a.score ||
      Number(featured.get(b.id)) - Number(featured.get(a.id)) ||
      (names.get(a.id) ?? '').localeCompare(names.get(b.id) ?? ''),
  )
  const weak = list.every((h) => h.fuzzyOnly)
  // Real matches exist: typo guesses would only be noise under them.
  const shown = weak ? list : list.filter((h) => !h.fuzzyOnly)
  let didYouMean: string | null = null
  if (weak) {
    const s = suggestCorrection(index, q)
    if (s && normalize(s) !== normalize(q)) didYouMean = s
  }
  return { hits: shown, weak, didYouMean }
}
