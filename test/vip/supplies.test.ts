import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { prisma } from '@/lib/prisma'
import { makeUser, req, setSession } from '../helpers'
import * as adminSupplies from '@/app/api/admin/vip/supplies/route'
import SuppliesPage from '@/app/vip/(club)/supplies/page'
import VipHub, { metadata as vipHubMeta } from '@/app/vip/research-hygiene/page'
import VipArticle, { generateMetadata as vipArticleMeta } from '@/app/vip/research-hygiene/[slug]/page'
import StoreHub, { metadata as storeHubMeta } from '@/app/(store)/learn/research-hygiene/page'
import StoreArticle, { generateMetadata as storeArticleMeta } from '@/app/(store)/learn/research-hygiene/[slug]/page'
import vipSitemap from '@/app/vip/sitemap'
import storeSitemap from '@/app/sitemap'
import { GET as vipRobots } from '@/app/vip/robots.txt/route'
import { SupplyCard } from '@/components/vip/supplies/supply-card'
import { AFFILIATE_DISCLOSURE, SUPPLIES_COPY, groupSupplies } from '@/lib/vip/supplies'
import { HYGIENE_ARTICLES, RUO_DISCLAIMER } from '@/lib/research-hygiene'

// app/sitemap.ts → lib/posts imports 'server-only' (a build-time marker package).
vi.mock('server-only', () => ({}))

const root = path.resolve(__dirname, '../..')
const html = (el: unknown) => renderToStaticMarkup(el as React.ReactElement)
// React escapes text: compare against the escaped form of a copy string.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')

/** Applies prisma/migrations-manual/010_vip_supplies.sql (statement by statement) to the throwaway DB. */
async function apply010() {
  const sql = readFileSync(path.join(root, 'prisma/migrations-manual/010_vip_supplies.sql'), 'utf8')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n')
  for (const stmt of sql.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean)) await prisma.$executeRawUnsafe(stmt)
}

async function redirectOf(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run()
    return null
  } catch (e) {
    const digest = String((e as { digest?: string }).digest || '')
    return digest.split(';')[2] ?? digest
  }
}

const post = (body: unknown) => adminSupplies.POST(req('/api/admin/vip/supplies', { body }))

const KEVIN = {
  vsup_brandzig_30g_1cc: { name: 'Brandzig Insulin Syringes 30G 1cc 1/2" 100-Pack', url: 'https://link.amazon/B04vrjtAR', category: 'DISPENSING' },
  vsup_onecare_31g_1ml: { name: 'ONE-CARE Syringes 1 ml/cc, 31G x 5/16" (8mm), 100pcs/box', url: 'https://link.amazon/B01uE2YIH', category: 'DISPENSING' },
  vsup_sharps_container: { name: 'Disposable Sharps Container', url: 'https://link.amazon/B0eEwukXr', category: 'SHARPS' },
  vsup_medpride_alcohol_pads: { name: 'MED PRIDE Sterile Alcohol Prep Pads, 70% Isopropyl, Medium 2-Ply, 200 Count', url: null, category: 'SURFACE_PREP' },
  vsup_bacteriostatic_water_10ml: { name: 'Bacteriostatic Water (0.9% benzyl alcohol), 10 ml', url: null, category: 'DILUENTS' },
} as const

beforeAll(async () => {
  await apply010()
})

describe('010_vip_supplies.sql — the owner-provided starting list', () => {
  it('loads exactly the five items with the exact links (no link → NULL), and a second run changes nothing', async () => {
    await apply010()
    const rows = await prisma.vipSupply.findMany({ where: { id: { in: Object.keys(KEVIN) } } })
    expect(rows).toHaveLength(5)
    for (const r of rows) {
      const k = KEVIN[r.id as keyof typeof KEVIN]
      expect(r.name).toBe(k.name)
      expect(r.affiliateUrl).toBe(k.url)
      expect(r.category).toBe(k.category)
      expect(r.active).toBe(true)
      expect(r.imageUrl).toBeNull()
    }
  })

  it('keeps an admin edit when run again', async () => {
    await prisma.vipSupply.update({ where: { id: 'vsup_sharps_container' }, data: { description: 'ZZ edited by admin' } })
    await apply010()
    expect((await prisma.vipSupply.findUniqueOrThrow({ where: { id: 'vsup_sharps_container' } })).description).toBe('ZZ edited by admin')
  })
})

describe('Supplies page (members only)', () => {
  it('signed out → /signin, non-member → /, suspended member still gets it', async () => {
    setSession(null)
    expect(await redirectOf(() => SuppliesPage())).toBe('/signin')
    setSession(await makeUser({ tag: 'sup-none' }))
    expect(await redirectOf(() => SuppliesPage())).toBe('/')
    setSession(await makeUser({ tag: 'sup-pastdue', tier: 'PLUS', status: 'PAST_DUE' }))
    expect(await redirectOf(() => SuppliesPage())).toBe('/')
    setSession(await makeUser({ tag: 'sup-susp', tier: 'CLUB', suspended: true }))
    expect(await redirectOf(() => SuppliesPage())).toBeNull()
  })

  it('renders the notice, disclosure, member line, sponsored links and "Link coming soon" for missing links', async () => {
    setSession(await makeUser({ tag: 'sup-member', tier: 'CLUB' }))
    const out = html(await SuppliesPage())
    for (const p of SUPPLIES_COPY.notice.points) expect(out).toContain(esc(p))
    expect(out).toContain('not intended for human consumption')
    expect(out).toContain(esc(AFFILIATE_DISCLOSURE))
    expect(out).toContain(esc(SUPPLIES_COPY.memberFreebies('Plus and Premium')))
    for (const k of Object.values(KEVIN)) {
      expect(out).toContain(esc(k.name))
      if (k.url) expect(out).toContain(`href="${k.url}" target="_blank" rel="sponsored nofollow noopener"`)
    }
    // two cards without a link, and no anchor to a made-up URL
    expect(out.match(/data-testid="link-coming-soon"/g)?.length).toBeGreaterThanOrEqual(2)
    expect(out.match(/href="https:\/\/link\.amazon\//g)?.length).toBe(3)
    // never hotlinks Amazon images
    expect(out).not.toMatch(/media-amazon|images-amazon|ssl-images-amazon/)
    // categories in order, empty ones hidden
    expect(out.indexOf('Syringes &amp; dispensing')).toBeLessThan(out.indexOf('Sharps disposal'))
    expect(out).not.toContain('>Storage<')
  })

  it('a card: null link → no anchor; https link → sponsored/nofollow/noopener in a new tab; uploaded image only', () => {
    const base = { id: 'x', name: 'ZZ pads', category: 'SURFACE_PREP', description: 'd', imageUrl: null, sortOrder: 0 }
    const none = html(createElement(SupplyCard, { item: { ...base, affiliateUrl: null } }))
    expect(none).toContain(SUPPLIES_COPY.comingSoon)
    expect(none).not.toContain('<a ')
    const bad = html(createElement(SupplyCard, { item: { ...base, affiliateUrl: 'javascript:alert(1)' } }))
    expect(bad).not.toContain('<a ')
    const linked = html(createElement(SupplyCard, { item: { ...base, affiliateUrl: 'https://link.amazon/abc', imageUrl: 'https://m.media-amazon.com/x.jpg' } }))
    expect(linked).toMatch(/<a href="https:\/\/link\.amazon\/abc" target="_blank" rel="sponsored nofollow noopener"/)
    expect(linked).toContain(esc(AFFILIATE_DISCLOSURE))
    expect(linked).not.toContain('media-amazon') // illustration instead
    expect(linked).toContain('data-testid="category-plate"')
    const uploaded = html(createElement(SupplyCard, { item: { ...base, affiliateUrl: null, imageUrl: '/api/vip/media/2026-12/abc.webp' } }))
    expect(uploaded).toContain('src="/api/vip/media/2026-12/abc.webp"')
  })

  it('groups by category order and drops empty categories', () => {
    const it_ = (id: string, category: string, sortOrder: number) => ({ id, name: id, category, description: '', affiliateUrl: null, imageUrl: null, sortOrder })
    const g = groupSupplies([it_('b', 'SHARPS', 1), it_('a2', 'DISPENSING', 20), it_('a1', 'DISPENSING', 10)])
    expect(g.map((x) => x.key)).toEqual(['DISPENSING', 'SHARPS'])
    expect(g[0].items.map((x) => x.id)).toEqual(['a1', 'a2'])
  })
})

describe('admin Supplies API', () => {
  it('anonymous and members → 401', async () => {
    for (const who of [null, await makeUser({ tag: 'sup-adm-member', tier: 'PREMIUM' })]) {
      setSession(who)
      const res = await post({ op: 'upsert', name: 'x', category: 'SHARPS', active: true })
      expect(res.status).toBe(401)
    }
    expect(await prisma.vipSupply.count({ where: { name: 'x' } })).toBe(0)
  })

  it('admin: create (empty link → NULL), paste a link later, hide, reorder, delete', async () => {
    const admin = await makeUser({ tag: 'sup-admin', role: 'ADMIN' })
    setSession({ ...admin, role: 'ADMIN' })
    const created = await post({ op: 'upsert', name: 'ZZ Sharps bin small', category: 'SHARPS', description: 'A small one.', affiliateUrl: '', imageUrl: '', active: true })
    expect(created.status).toBe(200)
    const { id } = await created.json()
    let row = await prisma.vipSupply.findUniqueOrThrow({ where: { id } })
    expect(row.affiliateUrl).toBeNull()
    expect(row.imageUrl).toBeNull()
    expect(row.sortOrder).toBeGreaterThan(10) // after the existing sharps container

    // paste the link later
    expect((await post({ op: 'upsert', id, name: row.name, category: 'SHARPS', description: row.description, affiliateUrl: 'https://link.amazon/zzTest', imageUrl: '/api/vip/media/2026-12/z.webp', active: true })).status).toBe(200)
    row = await prisma.vipSupply.findUniqueOrThrow({ where: { id } })
    expect(row.affiliateUrl).toBe('https://link.amazon/zzTest')
    expect(row.imageUrl).toBe('/api/vip/media/2026-12/z.webp')

    // reject non-https links and hotlinked product images
    expect((await post({ op: 'upsert', id, name: row.name, category: 'SHARPS', affiliateUrl: 'http://link.amazon/x', active: true })).status).toBe(400)
    expect((await post({ op: 'upsert', id, name: row.name, category: 'SHARPS', affiliateUrl: 'javascript:alert(1)', active: true })).status).toBe(400)
    expect((await post({ op: 'upsert', id, name: row.name, category: 'SHARPS', imageUrl: 'https://m.media-amazon.com/images/I/x.jpg', active: true })).status).toBe(400)
    expect((await post({ op: 'upsert', id, name: row.name, category: 'NOT_A_CATEGORY', active: true })).status).toBe(400)

    // reorder within the category
    expect((await post({ op: 'move', id, dir: 'up' })).status).toBe(200)
    const order = (await prisma.vipSupply.findMany({ where: { category: 'SHARPS' }, orderBy: { sortOrder: 'asc' } })).map((r) => r.id)
    expect(order[0]).toBe(id)

    // hide → not on the member page
    expect((await post({ op: 'active', id, active: false })).status).toBe(200)
    setSession(await makeUser({ tag: 'sup-view', tier: 'CLUB' }))
    expect(html(await SuppliesPage())).not.toContain('ZZ Sharps bin small')
    setSession({ ...admin, role: 'ADMIN' })

    expect((await post({ op: 'delete', id })).status).toBe(200)
    expect(await prisma.vipSupply.findUnique({ where: { id } })).toBeNull()
    expect((await post({ op: 'delete', id })).status).toBe(404)
    const audit = await prisma.auditLog.count({ where: { userId: admin.id, action: { startsWith: 'vip.supplies.' } } })
    expect(audit).toBeGreaterThanOrEqual(4)
  })
})

describe('research hygiene pages (public, both hosts)', () => {
  const slug = 'sharps-disposal'

  it('.vip hub + article: disclaimer, JSON-LD Article + BreadcrumbList, link to Supplies, indexable canonical metadata', async () => {
    setSession(null) // public: no session needed
    const hub = html(VipHub())
    expect(hub).toContain(esc(RUO_DISCLAIMER))
    for (const a of HYGIENE_ARTICLES) expect(hub).toContain(`href="/research-hygiene/${a.slug}"`)
    expect(hub).toContain('"@type":"BreadcrumbList"')

    const art = html(await VipArticle({ params: Promise.resolve({ slug }) }))
    expect(art).toContain(esc(RUO_DISCLAIMER))
    expect(art).toContain('"@type":"Article"')
    expect(art).toContain('"@type":"BreadcrumbList"')
    expect(art).toContain('https://vitalityproject.vip/research-hygiene/sharps-disposal')
    expect(art).toContain('href="/supplies"')
    expect(art).toContain('Members get the full sterile supplies list')

    const m = await vipArticleMeta({ params: Promise.resolve({ slug }) })
    expect(m.alternates?.canonical).toBe('https://vitalityproject.vip/research-hygiene/sharps-disposal')
    expect(m.robots).toMatchObject({ index: true, follow: true })
    expect(m.openGraph).toMatchObject({ type: 'article', url: 'https://vitalityproject.vip/research-hygiene/sharps-disposal' })
    expect(vipHubMeta.alternates?.canonical).toBe('https://vitalityproject.vip/research-hygiene')
  })

  it('.global hub + article: disclaimer, JSON-LD, sends readers to the VIP clubhouse, no affiliate links', async () => {
    const hub = html(StoreHub())
    expect(hub).toContain(esc(RUO_DISCLAIMER))
    expect(hub).toContain('href="/learn/research-hygiene/aseptic-technique"')

    const art = html(await StoreArticle({ params: Promise.resolve({ slug }) }))
    expect(art).toContain(esc(RUO_DISCLAIMER))
    expect(art).toContain('"@type":"Article"')
    expect(art).toContain('"@type":"BreadcrumbList"')
    expect(art).toContain('Get the full sterile research supplies list in the VIP clubhouse')
    expect(art).toContain('href="https://vitalityproject.vip/supplies"')
    expect(art).not.toMatch(/link\.amazon|amazon\.com|rel="sponsored/)
    // never links store product pages for supplies (they are archived)
    expect(art).not.toMatch(/href="\/products\//)

    const m = await storeArticleMeta({ params: Promise.resolve({ slug }) })
    expect(m.alternates?.canonical).toBe('https://vitalityproject.global/learn/research-hygiene/sharps-disposal')
    expect(storeHubMeta.alternates?.canonical).toBe('https://vitalityproject.global/learn/research-hygiene')
  })

  it('copy never gives amounts, administration or use on a person', () => {
    const all = JSON.stringify(HYGIENE_ARTICLES)
    expect(all).not.toMatch(/\b(inject\w*|dos(e|es|ing|age)|subcutaneous|intramuscular|units? of|self-administer\w*|your body|human use)\b/i)
  })

  it('both sitemaps list the hygiene pages on their own host', async () => {
    const vip = vipSitemap().map((e) => e.url)
    expect(vip).toContain('https://vitalityproject.vip/research-hygiene')
    for (const a of HYGIENE_ARTICLES) expect(vip).toContain(`https://vitalityproject.vip/research-hygiene/${a.slug}`)
    expect(vip.every((u) => u.startsWith('https://vitalityproject.vip/research-hygiene'))).toBe(true)

    const store = (await storeSitemap()).map((e) => e.url)
    expect(store).toContain('https://vitalityproject.global/learn/research-hygiene')
    for (const a of HYGIENE_ARTICLES) expect(store).toContain(`https://vitalityproject.global/learn/research-hygiene/${a.slug}`)
  })

  it('.vip robots.txt allows only the hygiene guides and names the sitemap', async () => {
    const body = await vipRobots().text()
    expect(body).toContain('Allow: /research-hygiene')
    expect(body).toContain('Disallow: /\n')
    expect(body).toContain('Sitemap: https://vitalityproject.vip/sitemap.xml')
  })
})
