import { beforeAll, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { prisma } from '@/lib/prisma'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { getProductList, searchCatalog } from '@/lib/catalog'
import { editDistance, expandSynonyms, normalize, rankProducts, tokenize, type SearchDoc } from '@/lib/search'
import { GET as searchGET } from '@/app/api/products/search/route'
import SearchPage from '@/app/(store)/search/page'
import { req } from '../helpers'

vi.mock('next/navigation', async (orig) => ({ ...(await orig<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }), usePathname: () => '/search' }))

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// Names in the shape of the real catalogue (no invented products are returned:
// everything ranked comes from this list).
const DOCS: SearchDoc[] = [
  { id: 'bpc', name: 'BPC-157', sku: 'VP-BPC-5MG', tags: ['recovery'], category: 'Repair & Recovery', sizes: [{ name: '5 mg' }, { name: '10 mg' }] },
  { id: 'tb', name: 'TB-500', tags: ['recovery'], category: 'Repair & Recovery' },
  { id: 'reta', name: 'Retatrutide', category: 'Weight Loss', featured: true },
  { id: 'tirz', name: 'Tirzepatide', category: 'Weight Loss' },
  { id: 'ghk', name: 'GHK-Cu', category: 'Longevity & Aesthetics' },
  { id: 'nad', name: 'NAD+', category: 'Longevity' },
  { id: 'mt2', name: 'Melanotan 2' },
  { id: 'epi', name: 'Epithalon', category: 'Longevity' },
  { id: 'bac', name: 'Bacteriostatic Water', category: 'Supplies' },
  { id: 'ipa', name: 'Ipamorelin', description: 'A research peptide studied in vitro.' },
  { id: 'cjc', name: 'CJC-1295 + Ipamorelin' },
  { id: 'syr', name: 'Insulin Syringes', category: 'Supplies' },
]
const ids = (q: string) => rankProducts(DOCS, q).hits.map((h) => h.id)

describe('search: pure ranking', () => {
  it('normalises and tokenises names the way shoppers type them', () => {
    expect(normalize('NAD+')).toBe('nad plus')
    expect(normalize('  BPC‑157 ')).toBe('bpc 157')
    expect(tokenize('bpc157')).toEqual(['bpc157', 'bpc', '157'])
    expect(editDistance('retatrutide', 'retatrutdie')).toBe(1) // transposition
    expect(editDistance('abc', 'xyz', 1)).toBe(2) // bails out above max
  })

  it('exact, prefix, compact and SKU matches', () => {
    expect(ids('BPC-157')[0]).toBe('bpc')
    expect(ids('bpc157')[0]).toBe('bpc')
    expect(ids('bpc 157')[0]).toBe('bpc')
    expect(ids('bpc')[0]).toBe('bpc')
    expect(ids('reta')).toEqual(['reta'])
    expect(ids('vp-bpc')).toContain('bpc')
    expect(ids('ghkcu')[0]).toBe('ghk')
    expect(ids('nad+')[0]).toBe('nad')
    expect(ids('ipamorelin')).toEqual(expect.arrayContaining(['ipa', 'cjc']))
    expect(ids('ipamorelin')[0]).toBe('ipa')
  })

  it('tolerates typos and says what it guessed', () => {
    const r = rankProducts(DOCS, 'retatrutdie')
    expect(r.hits[0].id).toBe('reta')
    expect(r.weak).toBe(true)
    expect(r.didYouMean).toBe('Retatrutide')
    expect(ids('tirzepatid')[0]).toBe('tirz')
    expect(ids('tirzepitide')[0]).toBe('tirz')
    expect(ids('epithlon')[0]).toBe('epi')
    expect(rankProducts(DOCS, 'bacterostatic watr').didYouMean).toBe('Bacteriostatic Water')
    // A real match hides typo guesses and needs no "did you mean".
    const ok = rankProducts(DOCS, 'retatrutide')
    expect(ok.weak).toBe(false)
    expect(ok.didYouMean).toBeNull()
  })

  it('synonyms widen to real product names only', () => {
    expect(expandSynonyms('mt2')).toBe('melanotan 2')
    expect(expandSynonyms('bpc')).toBeNull()
    expect(ids('mt2')[0]).toBe('mt2')
    expect(ids('epitalon')[0]).toBe('epi')
    expect(ids('bac water')[0]).toBe('bac')
    expect(ids('syringe')[0]).toBe('syr')
  })

  it('no noise: numbers are never fuzzed, short words never fuzzed, nonsense finds nothing', () => {
    expect(ids('157')).toEqual(['bpc'])
    expect(ids('600')).toEqual([])
    expect(ids('xq')).toEqual([])
    expect(rankProducts(DOCS, 'qqqqqq').hits).toEqual([])
    expect(rankProducts(DOCS, '   ').hits).toEqual([])
    // Short words in descriptions don't match everything.
    expect(ids('in')).not.toContain('ipa')
  })
})

describe('search: store page, /products and API', () => {
  let name: string
  let slug: string
  let id: string
  beforeAll(async () => {
    const u = uniq()
    name = `Zzqfactorin ${u}`
    slug = `zz-search-${u}`
    const p = await prisma.product.create({
      data: {
        name,
        slug,
        description: 'zz',
        price: 4200,
        status: 'ACTIVE',
        cost: 1234,
        variants: { create: [{ name: '5 mg', price: 4200, inventory: 3 }] },
      },
    })
    id = p.id
    await prisma.product.create({ data: { name: `Zzqfactorin draft ${u}`, slug: `zz-search-d-${u}`, description: 'zz', price: 1, status: 'DRAFT' } })
    revalidateCatalog()
  })

  it('searchCatalog finds an active product through a typo, never a draft', async () => {
    const exact = await searchCatalog('zzqfactorin')
    expect(exact.products.map((p) => p.id)).toEqual([id])
    const typo = await searchCatalog('zzqfactroin')
    expect(typo.products.map((p) => p.id)).toEqual([id])
    expect(typo.didYouMean?.toLowerCase()).toBe('zzqfactorin')
    expect((await getProductList({ search: 'zzqfactroin' })).map((p) => p.id)).toEqual([id])
  })

  it('the API keeps its array shape, public fields only, and offers did-you-mean for the type-ahead', async () => {
    const arr = await (await searchGET(req('http://localhost/api/products/search?q=zzqfactorin'))).json()
    expect(Array.isArray(arr)).toBe(true)
    expect(arr.map((p: { id: string }) => p.id)).toEqual([id])
    expect(arr[0]).not.toHaveProperty('cost')
    const sug = await (await searchGET(req('http://localhost/api/products/search?q=zzqfactroin&format=suggest&limit=6'))).json()
    expect(sug.products.map((p: { id: string }) => p.id)).toEqual([id])
    expect(sug.didYouMean.toLowerCase()).toBe('zzqfactorin')
    expect(await (await searchGET(req('http://localhost/api/products/search?q='))).json()).toEqual([])
  })

  it('the results page shows "Did you mean" for a weak query', async () => {
    const el = await SearchPage({ searchParams: Promise.resolve({ q: 'zzqfactroin' }) })
    const html = renderToStaticMarkup(el)
    expect(html).toContain('did-you-mean')
    expect(html).toContain(name)
    const strong = renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: 'zzqfactorin' }) }))
    expect(strong).not.toContain('did-you-mean')
  })
})
