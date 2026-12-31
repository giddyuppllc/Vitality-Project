import { beforeAll, describe, expect, it } from 'vitest'
import type { ReactElement } from 'react'
import { prisma } from '@/lib/prisma'
import { GET as contentGET } from '@/app/api/admin/content/route'
import { PUT as contentPUT, DELETE as contentDELETE } from '@/app/api/admin/content/[id]/route'
import MembershipPage from '@/app/(store)/membership/page'
import { buildPlans } from '@/app/(store)/membership/membership-client'
import { getContent } from '@/lib/site-content'
import {
  CONTENT_BLOCKS,
  cleanContent,
  contentBlock,
  contentFromStored,
  contentKey,
  fillTokens,
  type MembershipContent,
} from '@/lib/site-content-defs'
import { getTierBenefits } from '@/lib/tier-benefits'
import { makeUser, params, req, setSession } from '../helpers'

const put = (id: string, values: unknown) => contentPUT(req('http://localhost/x', { method: 'PUT', body: { values } }), params({ id }))
const reset = (id: string) => contentDELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id }))

describe('page copy (admin/content)', () => {
  let admin: { id: string; email: string }
  let customer: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'content-admin', role: 'ADMIN' })
    customer = await makeUser({ tag: 'content-cust' })
  })
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

  it('every block’s shipped copy passes its own validation', () => {
    for (const b of CONTENT_BLOCKS) {
      const r = cleanContent(b, b.defaults)
      expect(r.ok, b.id).toBe(true)
      if (r.ok) expect(r.values).toEqual(b.defaults)
      for (const f of b.fields) expect(b.defaults, `${b.id}.${f.key}`).toHaveProperty(f.key)
    }
  })

  it('is admin-only', async () => {
    setSession(null)
    expect((await contentGET()).status).toBe(401)
    setSession({ ...customer, role: 'CUSTOMER' })
    expect((await put('membership.hero', { title: 'x' })).status).toBe(401)
    expect((await reset('membership.hero')).status).toBe(401)
  })

  it('with nothing saved, the store reads the shipped copy', async () => {
    await prisma.siteSetting.deleteMany({ where: { key: { startsWith: 'content:' } } })
    asAdmin()
    const hero = await getContent('membership.hero')
    expect(hero).toEqual(contentBlock('membership.hero')!.defaults)
    const all = (await (await contentGET()).json()).blocks as Array<{ id: string; edited: string[] }>
    expect(all.map((b) => b.id)).toEqual(CONTENT_BLOCKS.map((b) => b.id))
    expect(all.every((b) => b.edited.length === 0)).toBe(true)
  })

  it('a save stores only the changed fields, is audited, and the store sees it at once', async () => {
    asAdmin()
    const res = await put('membership.hero', { title: 'ZZ Join the', included: ['ZZ one', 'Free shipping with {freeShippingTiers}'] })
    expect(res.status).toBe(200)
    const row = await prisma.siteSetting.findUniqueOrThrow({ where: { key: contentKey('membership.hero') } })
    expect(Object.keys(JSON.parse(row.value)).sort()).toEqual(['included', 'title'])
    expect((await getContent('membership.hero')).title).toBe('ZZ Join the')
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'content.update', entityId: 'membership.hero', userId: admin.id } })
    const meta = JSON.parse(String(log.metadata))
    expect(meta.changes.map((c: { field: string }) => c.field).sort()).toEqual(['included', 'title'])

    // the membership page hands the edited copy to the client
    const page = (await MembershipPage()) as ReactElement<{ content: MembershipContent }>
    expect(page.props.content['membership.hero'].title).toBe('ZZ Join the')
  })

  it('reset puts the block back and removes the row', async () => {
    asAdmin()
    const res = await reset('membership.hero')
    expect(res.status).toBe(200)
    expect(await prisma.siteSetting.findUnique({ where: { key: contentKey('membership.hero') } })).toBeNull()
    expect((await getContent('membership.hero')).title).toBe(contentBlock('membership.hero')!.defaults.title)
    expect(await prisma.auditLog.count({ where: { action: 'content.reset', entityId: 'membership.hero' } })).toBe(1)
  })

  it('refuses bad input: unknown block or field, empty required text, too long, unsafe links', async () => {
    asAdmin()
    expect((await put('nope.block', {})).status).toBe(404)
    expect((await put('membership.hero', { colour: 'red' })).status).toBe(400)
    expect((await put('membership.hero', { title: '   ' })).status).toBe(400)
    expect((await put('membership.hero', { intro: 'x'.repeat(401) })).status).toBe(400)
    expect((await put('home.hero', { primaryHref: 'javascript:alert(1)' })).status).toBe(400)
    expect((await put('home.hero', { primaryHref: '//evil.example' })).status).toBe(400)
    expect((await put('home.hero', { image: 'http://insecure.invalid/a.jpg' })).status).toBe(400)
    expect((await put('membership.plans', { popularTier: 'GOLD' })).status).toBe(400)
    expect((await put('home.categories', { cards: [{ title: 'ZZ', desc: '', href: '/products' }] })).status).toBe(400) // tile needs a photo
    expect(await prisma.siteSetting.count({ where: { key: { startsWith: 'content:' } } })).toBe(0)
  })

  it('the ribbon, badges and voucher note on the plan cards follow the admin copy', async () => {
    asAdmin()
    expect((await put('membership.plans', { popularTier: 'PREMIUM', popularLabel: 'ZZ Best', badgeCLUB: 'ZZ Start here', badgePREMIUM: '' })).status).toBe(200)
    const tiers = await getTierBenefits()
    const plans = buildPlans(tiers, await getContent('membership.plans'))
    expect(plans.filter((p) => p.popular).map((p) => p.tier)).toEqual(['PREMIUM'])
    expect(plans.find((p) => p.tier === 'CLUB')?.savings).toBe('ZZ Start here')
    expect(plans.find((p) => p.tier === 'PREMIUM')?.savings).toBeNull()
    // shipped copy: Level 2 carries the ribbon, Level 3 says "Fully coached"
    const shipped = buildPlans(tiers)
    expect(shipped.filter((p) => p.popular).map((p) => p.tier)).toEqual(['PLUS'])
    expect(shipped.find((p) => p.tier === 'PREMIUM')?.savings).toBe('Fully coached')
    await reset('membership.plans')
  })

  it('cards keep their order; blank rows are dropped', async () => {
    asAdmin()
    const cards = [
      { title: 'ZZ B', desc: 'second' },
      { title: '', desc: '' },
      { title: 'ZZ A', desc: 'first' },
    ]
    expect((await put('membership.perks', { cards })).status).toBe(200)
    expect((await getContent('membership.perks')).cards).toEqual([{ title: 'ZZ B', desc: 'second' }, { title: 'ZZ A', desc: 'first' }])
    await reset('membership.perks')
  })

  it('a hand-edited or broken row never breaks a page', () => {
    const b = contentBlock('home.hero')!
    expect(contentFromStored(b, 'not json')).toEqual(b.defaults)
    const v = contentFromStored(b, JSON.stringify({ title: 'ZZ ok', primaryHref: 'javascript:x', junk: 1 }))
    expect(v.title).toBe('ZZ ok')
    expect(v.primaryHref).toBe(b.defaults.primaryHref)
  })

  it('fills {tokens} and leaves unknown ones as written', () => {
    expect(fillTokens('Free with {freeShippingTiers} {other}', { freeShippingTiers: 'A and B' })).toBe('Free with A and B {other}')
  })
})
