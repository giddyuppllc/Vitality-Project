import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { toggleKey } from '@/lib/vip/notification-types'
import { offerLive, resolveOffer, valueHeadline, listPartnerNetwork, getPartnerPage } from '@/lib/vip/partner-network'
import { GET as adminGET, POST as adminPOST } from '@/app/api/admin/vip/partners/network/route'
import { GET as assetGET } from '@/app/api/admin/vip/partners/asset/route'
import { GET as dirGET } from '@/app/api/vip/partners/route'
import { GET as oneGET } from '@/app/api/vip/partners/[slug]/route'
import { GET as videoGET } from '@/app/api/vip/partners/video/[id]/route'
import { renderToStaticMarkup } from 'react-dom/server'
import DirectoryPage from '@/app/vip/(club)/rewards/partners/page'
import ProfilePage from '@/app/vip/(club)/rewards/partners/[slug]/page'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
type U = { id: string; email: string; role?: string }

let admin: U
let club: U
let plus: U
let elite: U
let outsider: U

async function partner(extra: Record<string, unknown> = {}) {
  return prisma.vipPartner.create({ data: { name: `ZZ Partner ${uniq()}`, slug: `zz-pn-${uniq()}`, ...extra } })
}
const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
const post = (body: unknown) => adminPOST(req('/api/admin/vip/partners/network', { body }))

const percentOffer = {
  title: 'ZZ Member pricing',
  description: '',
  terms: '',
  kind: 'PERCENT',
  redeemMethod: 'CODE',
  redeemUrl: null,
  code: 'ZZSHARED',
  tierValues: { CLUB: { percent: 10 }, PLUS: { percent: 15, code: 'ZZPLUS' }, PREMIUM: { percent: 25, code: 'ZZELITE' } },
  items: [],
  startsAt: null,
  endsAt: null,
  active: true,
}

beforeAll(async () => {
  admin = { ...(await makeUser({ tag: 'pn-admin', role: 'ADMIN' })), role: 'ADMIN' }
  club = await makeUser({ tag: 'pn-club', tier: 'CLUB' })
  plus = await makeUser({ tag: 'pn-plus', tier: 'PLUS' })
  elite = await makeUser({ tag: 'pn-elite', tier: 'PREMIUM' })
  outsider = await makeUser({ tag: 'pn-none' })
})

beforeEach(() => {
  vi.mocked(sendEmail).mockClear()
})

describe('tier-specific offer resolution', () => {
  const base = {
    id: 'o1',
    partnerId: 'p1',
    title: 'T',
    description: '',
    terms: '',
    kind: 'PERCENT' as const,
    redeemMethod: 'CODE' as const,
    redeemUrl: null,
    code: 'SHARED',
    tierValues: { CLUB: { percent: 10 }, PLUS: { percent: 15, code: 'PLUSCODE' }, PREMIUM: { percent: 25, code: 'ELITECODE' } },
    items: [],
    startsAt: null,
    endsAt: null,
    active: true,
    sortOrder: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  }

  it('each level sees only its own value and code; higher levels are listed without codes', () => {
    const c = resolveOffer(base, 'CLUB')!
    expect(c.mine).toMatchObject({ tier: 'CLUB', percent: 10, code: 'SHARED' })
    expect(c.higher.map((h) => [h.tier, h.percent])).toEqual([['PLUS', 15], ['PREMIUM', 25]])
    expect(JSON.stringify(c.higher)).not.toContain('CODE')
    const p = resolveOffer(base, 'PLUS')!
    expect(p.mine).toMatchObject({ percent: 15, code: 'PLUSCODE' })
    expect(p.higher.map((h) => h.tier)).toEqual(['PREMIUM'])
    expect(JSON.stringify(p)).not.toContain('ELITECODE')
    const e = resolveOffer(base, 'PREMIUM')!
    expect(e.mine).toMatchObject({ percent: 25, code: 'ELITECODE' })
    expect(e.higher).toEqual([])
    expect(valueHeadline(e.mine!)).toBe('25% off')
  })

  it('an offer that starts at a higher level is an upsell only (no code); NONE never gets a code', () => {
    const o = { ...base, tierValues: { PREMIUM: { percent: 30 } } }
    const c = resolveOffer(o, 'CLUB')!
    expect(c.mine).toBeNull()
    expect(c.higher).toHaveLength(1)
    expect(resolveOffer(o, 'NONE')!.mine).toBeNull()
  })

  it('inactive or out-of-date offers are hidden', () => {
    const now = new Date('2026-06-01T00:00:00Z')
    expect(resolveOffer({ ...base, active: false }, 'PREMIUM', now)).toBeNull()
    expect(resolveOffer({ ...base, startsAt: new Date('2026-07-01T00:00:00Z') }, 'PREMIUM', now)).toBeNull()
    expect(resolveOffer({ ...base, endsAt: new Date('2026-05-01T00:00:00Z') }, 'PREMIUM', now)).toBeNull()
    expect(offerLive({ ...base, endsAt: new Date('2026-07-01T00:00:00Z') }, now)).toBe(true)
  })

  it('SKU offers: per-level member price or percent on listed products', () => {
    const o = {
      ...base,
      kind: 'SKU' as const,
      tierValues: { CLUB: {}, PLUS: {}, PREMIUM: {} },
      items: [
        { name: 'ZZ Shake', sku: 'SH-1', regularCents: 5000, tiers: { CLUB: { priceCents: 4500 }, PLUS: { priceCents: 4000 }, PREMIUM: { percent: 30 } } },
        { name: 'ZZ Bar', tiers: { PREMIUM: { priceCents: 200 } } },
      ],
    }
    expect(resolveOffer(o, 'CLUB')!.mine!.items).toEqual([{ name: 'ZZ Shake', sku: 'SH-1', productId: null, regularCents: 5000, priceCents: 4500, percent: null }])
    const e = resolveOffer(o, 'PREMIUM')!.mine!
    expect(e.items.map((i) => [i.name, i.priceCents, i.percent])).toEqual([['ZZ Shake', null, 30], ['ZZ Bar', 200, null]])
    expect(valueHeadline(resolveOffer(o, 'CLUB')!.mine!)).toBe('Member pricing on ZZ Shake')
  })
})

describe('admin API', () => {
  it('refuses anonymous and non-admin callers (GET and POST)', async () => {
    const p = await partner()
    for (const who of [null, elite]) {
      setSession(who)
      expect((await adminGET(req(`/api/admin/vip/partners/network?partnerId=${p.id}`))).status).toBe(401)
      expect((await post({ op: 'offer.create', partnerId: p.id, offer: percentOffer })).status).toBe(401)
      expect((await assetGET(req('/api/admin/vip/partners/asset?file=abcdefghijkl'))).status).toBe(401)
    }
    expect(await prisma.vipPartnerOffer.count({ where: { partnerId: p.id } })).toBe(0)
  })

  it('creates profile, product and offer; validates; audit-logs every write', async () => {
    const p = await partner()
    asAdmin()
    let r = await post({
      op: 'profile.save',
      partnerId: p.id,
      profile: {
        tagline: 'ZZ tagline',
        synopsis: 'ZZ **bold** synopsis',
        gallery: [{ url: 'https://cdn.zz.invalid/a.jpg', caption: 'ZZ' }],
        socials: [{ label: 'Instagram', url: 'https://instagram.com/zz' }],
        published: true,
        featured: true,
        sortOrder: 3,
      },
    })
    expect(r.status).toBe(200)
    r = await post({ op: 'profile.save', partnerId: p.id, profile: { gallery: [{ url: 'javascript:alert(1)' }], published: true, featured: false } })
    expect(r.status).toBe(400)
    r = await post({ op: 'product.create', partnerId: p.id, product: { name: 'ZZ Shake', sku: 'SH-1' } })
    expect(r.status).toBe(201)
    r = await post({ op: 'offer.create', partnerId: p.id, offer: { ...percentOffer, tierValues: {} } })
    expect(r.status).toBe(400) // no level
    r = await post({ op: 'offer.create', partnerId: p.id, offer: { ...percentOffer, tierValues: { CLUB: { percent: null } } } })
    expect(r.status).toBe(400) // percent missing
    r = await post({ op: 'offer.create', partnerId: p.id, offer: { ...percentOffer, redeemMethod: 'ONLINE' } })
    expect(r.status).toBe(400) // online needs a link
    r = await post({ op: 'offer.create', partnerId: p.id, offer: percentOffer })
    expect(r.status).toBe(201)
    const g = await (await adminGET(req(`/api/admin/vip/partners/network?partnerId=${p.id}`))).json()
    expect(g.profile.featured).toBe(true)
    expect(g.products).toHaveLength(1)
    expect(g.offers).toHaveLength(1)
    const actions = (await prisma.auditLog.findMany({ where: { userId: admin.id, action: { startsWith: 'vip.partner.' } } })).map((a) => a.action)
    for (const a of ['vip.partner.profile.save', 'vip.partner.products.create', 'vip.partner.offer.create']) expect(actions).toContain(a)
  })

  it('reorders partners into the directory order', async () => {
    const a = await partner({ name: 'ZZ Order A' })
    const b = await partner({ name: 'ZZ Order B' })
    asAdmin()
    expect((await post({ op: 'reorder', kind: 'partners', ids: [b.id, a.id] })).status).toBe(200)
    const rows = await prisma.vipPartnerProfile.findMany({ where: { partnerId: { in: [a.id, b.id] } } })
    expect(rows.find((r) => r.partnerId === b.id)!.sortOrder).toBe(0)
    expect(rows.find((r) => r.partnerId === a.id)!.sortOrder).toBe(1)
    // A points-only partner stays listed after being ordered.
    expect(rows.every((r) => r.published)).toBe(true)
  })
})

describe('member gating + directory', () => {
  it('non-members get 401/403; members see only their level’s code', async () => {
    const p = await partner()
    await prisma.vipPartnerOffer.create({ data: { partnerId: p.id, ...percentOffer, kind: 'PERCENT', redeemMethod: 'CODE' } })
    setSession(null)
    expect((await dirGET(req('/api/vip/partners'))).status).toBe(401)
    setSession(outsider)
    expect((await dirGET(req('/api/vip/partners'))).status).toBe(403)
    expect((await oneGET(req(`/api/vip/partners/${p.slug}`), params({ slug: p.slug }))).status).toBe(403)

    setSession(club)
    const c = await (await oneGET(req(`/api/vip/partners/${p.slug}`), params({ slug: p.slug }))).json()
    expect(c.offers[0].mine.code).toBe('ZZSHARED')
    expect(JSON.stringify(c)).not.toContain('ZZPLUS')
    expect(JSON.stringify(c)).not.toContain('ZZELITE')
    setSession(plus)
    const pl = await (await oneGET(req(`/api/vip/partners/${p.slug}`), params({ slug: p.slug }))).json()
    expect(pl.offers[0].mine).toMatchObject({ percent: 15, code: 'ZZPLUS' })
    expect(JSON.stringify(pl)).not.toContain('ZZELITE')

    setSession(club)
    const d = await (await dirGET(req(`/api/vip/partners?q=${encodeURIComponent(p.name)}`))).json()
    expect(d.partners).toHaveLength(1)
    expect(d.partners[0].myHeadline).toBe('10% off')
  })

  it('draft profiles and inactive partners are hidden; featured comes first; category filter works', async () => {
    const tag = uniq()
    const draft = await partner({ name: `ZZ Draft ${tag}` })
    await prisma.vipPartnerProfile.create({ data: { partnerId: draft.id, published: false } })
    const off = await partner({ name: `ZZ Off ${tag}`, active: false })
    const plain = await partner({ name: `ZZ Aaa ${tag}`, category: `Cat${tag}` })
    const star = await partner({ name: `ZZ Zzz ${tag}`, category: `Cat${tag}` })
    await prisma.vipPartnerProfile.create({ data: { partnerId: star.id, published: true, featured: true } })
    const { partners, categories } = await listPartnerNetwork('CLUB', { q: tag })
    expect(partners.map((p) => p.id)).toEqual([star.id, plain.id])
    expect(categories).toContain(`Cat${tag}`)
    expect((await listPartnerNetwork('CLUB', { q: tag, category: `cat${tag}` })).partners).toHaveLength(2)
    expect(await getPartnerPage(draft.slug, 'PREMIUM')).toBeNull()
    expect(await getPartnerPage(off.slug, 'PREMIUM')).toBeNull()
    expect(await getPartnerPage(draft.slug, 'PREMIUM', { preview: true })).not.toBeNull()
    setSession(elite)
    expect((await oneGET(req(`/api/vip/partners/${draft.slug}`), params({ slug: draft.slug }))).status).toBe(404)
  })

  it('a partner video plays only for members, and only while a published profile uses it', async () => {
    const file = await prisma.vipFile.create({ data: { storageKey: `${crypto.randomUUID()}.mp4`, fileName: 'zz.mp4', mimeType: 'video/mp4', sizeBytes: 10 } })
    const p = await partner()
    await prisma.vipPartnerProfile.create({ data: { partnerId: p.id, published: false, videoFileId: file.id } })
    setSession(outsider)
    expect((await videoGET(req(`/api/vip/partners/video/${file.id}`), params({ id: file.id }))).status).toBe(403)
    setSession(club)
    expect((await videoGET(req(`/api/vip/partners/video/${file.id}`), params({ id: file.id }))).status).toBe(404) // draft
  })
})

describe('announcements', () => {
  async function ready() {
    const p = await partner()
    await prisma.vipPartnerProfile.create({ data: { partnerId: p.id, published: true } })
    await prisma.vipPartnerOffer.create({ data: { partnerId: p.id, ...percentOffer, kind: 'PERCENT', redeemMethod: 'CODE' } })
    return p
  }
  const notices = (userId: string) => prisma.vipNotification.findMany({ where: { userId, type: 'partner.announced' } })

  it('reaches only the chosen levels, once — a double click returns the first announcement', async () => {
    const p = await ready()
    asAdmin()
    const key = `pa_${uniq()}`
    const body = { op: 'announce', partnerId: p.id, idempotencyKey: key, title: `ZZ New partner ${p.name}`, body: 'ZZ welcome', tiers: ['PLUS', 'PREMIUM'], sendEmail: false }
    const [r1, r2] = await Promise.all([post(body), post(body)])
    expect([r1.status, r2.status].sort()).toEqual([200, 201])
    expect(await prisma.vipPartnerAnnouncement.count({ where: { partnerId: p.id } })).toBe(1)
    expect(await notices(club.id).then((n) => n.filter((x) => x.title === body.title))).toHaveLength(0)
    expect(await notices(plus.id).then((n) => n.filter((x) => x.title === body.title))).toHaveLength(1)
    const eliteNotice = (await notices(elite.id)).filter((x) => x.title === body.title)
    expect(eliteNotice).toHaveLength(1)
    expect(eliteNotice[0].href).toBe(`/rewards/partners/${p.slug}`)
    expect(eliteNotice[0].body).toContain('25% off')
    expect(await notices(outsider.id)).toHaveLength(0)
    // Same key again later: still the one announcement, nothing new sent.
    const r3 = await post(body)
    expect(r3.status).toBe(200)
    expect((await r3.json()).duplicate).toBe(true)
    expect((await notices(plus.id)).filter((x) => x.title === body.title)).toHaveLength(1)
    const a = await prisma.vipPartnerAnnouncement.findFirstOrThrow({ where: { partnerId: p.id } })
    expect(a.status).toBe('DONE')
    expect(a.inAppSent).toBeGreaterThanOrEqual(2)
    expect(a.tiers).toEqual(['PLUS', 'PREMIUM'])
    expect(await prisma.auditLog.count({ where: { action: 'vip.partner.announce', entityId: a.id } })).toBe(1)
  })

  it('a second announcement needs “again”; a draft or inactive partner cannot be announced', async () => {
    const p = await ready()
    asAdmin()
    const mk = (extra: Record<string, unknown> = {}) => ({ op: 'announce', partnerId: p.id, idempotencyKey: `pa_${uniq()}`, title: 'ZZ again', tiers: ['CLUB'], ...extra })
    expect((await post(mk())).status).toBe(201)
    const again = await post(mk())
    expect(again.status).toBe(409)
    expect((await again.json()).code).toBe('already_announced')
    expect((await post(mk({ again: true }))).status).toBe(201)
    expect(await prisma.vipPartnerAnnouncement.count({ where: { partnerId: p.id } })).toBe(2)

    const draft = await partner()
    await prisma.vipPartnerProfile.create({ data: { partnerId: draft.id, published: false } })
    expect((await post({ ...mk(), partnerId: draft.id })).status).toBe(409)
    const off = await partner({ active: false })
    expect((await post({ ...mk(), partnerId: off.id })).status).toBe(409)
  })

  it('email only when ticked AND switched on; respects the member’s rewards email choice', async () => {
    const p = await ready()
    asAdmin()
    const mk = (extra: Record<string, unknown>) => ({ op: 'announce', partnerId: p.id, idempotencyKey: `pa_${uniq()}`, title: 'ZZ email test', tiers: ['PREMIUM'], again: true, ...extra })
    const mailedTo = () => vi.mocked(sendEmail).mock.calls.map((c) => c[0].to)

    // Default: the new email type is off → no email even when ticked.
    let a = await (await post(mk({ sendEmail: true }))).json()
    expect(a.announcement.emailSent).toBe(0)
    expect(a.announcement.emailNote).toContain('switched off')
    expect(mailedTo()).not.toContain(elite.email)

    await prisma.siteSetting.upsert({ where: { key: toggleKey('partner.announced', 'email') }, update: { value: '1' }, create: { key: toggleKey('partner.announced', 'email'), value: '1' } })
    try {
      // Switched on but not ticked → no email.
      vi.mocked(sendEmail).mockClear()
      a = await (await post(mk({ sendEmail: false }))).json()
      expect(mailedTo()).not.toContain(elite.email)
      // Ticked + on → emailed.
      a = await (await post(mk({ sendEmail: true }))).json()
      expect(mailedTo()).toContain(elite.email)
      // The member turned rewards emails off → skipped.
      const quiet = await makeUser({ tag: 'pn-quiet', tier: 'PREMIUM' })
      await prisma.vipProfile.create({ data: { userId: quiet.id, emailRewards: false } })
      vi.mocked(sendEmail).mockClear()
      await post(mk({ sendEmail: true }))
      expect(mailedTo()).toContain(elite.email)
      expect(mailedTo()).not.toContain(quiet.email)
      expect((await notices(quiet.id)).length).toBeGreaterThan(0)
    } finally {
      await prisma.siteSetting.deleteMany({ where: { key: toggleKey('partner.announced', 'email') } })
    }
  })
})

describe('member pages', () => {
  const html = (el: unknown) => renderToStaticMarkup(el as React.ReactElement)
  async function redirectOf(fn: () => Promise<unknown>): Promise<string | null> {
    try {
      await fn()
      return null
    } catch (e) {
      const d = (e as { digest?: string }).digest ?? ''
      if (d.startsWith('NEXT_REDIRECT')) return d.split(';')[2]
      throw e
    }
  }

  it('gate non-members; render the directory and the profile with the member’s own code', async () => {
    const p = await partner({ category: 'ZZ Nutrition' })
    await prisma.vipPartnerProfile.create({
      data: { partnerId: p.id, published: true, tagline: 'ZZ shakes for training days', synopsis: '## ZZ About\n\nZZ <script>x</script> **made fresh**', gallery: [{ url: 'https://cdn.zz.invalid/g.jpg', caption: 'ZZ cap' }] },
    })
    await prisma.vipPartnerProduct.create({ data: { partnerId: p.id, name: 'ZZ Vanilla shake' } })
    await prisma.vipPartnerOffer.create({ data: { partnerId: p.id, ...percentOffer, kind: 'PERCENT', redeemMethod: 'CODE' } })
    const sp = { searchParams: Promise.resolve({ q: p.name }) }
    const pp = { params: Promise.resolve({ slug: p.slug }) }
    setSession(null)
    expect(await redirectOf(() => DirectoryPage(sp))).toBe('/signin')
    setSession(outsider)
    expect(await redirectOf(() => DirectoryPage(sp))).toBe('/')
    expect(await redirectOf(() => ProfilePage(pp))).toBe('/')

    setSession(plus)
    const dir = html(await DirectoryPage(sp))
    expect(dir).toContain(p.name)
    expect(dir).toContain('15% off')
    const prof = html(await ProfilePage(pp))
    expect(prof).toContain('ZZ shakes for training days')
    expect(prof).toContain('ZZPLUS')
    expect(prof).not.toContain('ZZELITE')
    expect(prof).not.toContain('ZZSHARED')
    expect(prof).toContain('25% off') // the Elite upsell, without its code
    expect(prof).toContain('ZZ Vanilla shake')
    expect(prof).toContain('<strong>made fresh</strong>')
    expect(prof).not.toContain('<script>')
  })
})
