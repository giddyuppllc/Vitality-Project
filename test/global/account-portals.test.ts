import { beforeAll, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { prisma } from '@/lib/prisma'
import { getPortalFlags, portalLinks } from '@/lib/account-portals'
import { GET as portalsGET } from '@/app/api/account/portals/route'
import AccountLayout from '@/app/(store)/account/layout'
import { makeUser, setSession } from '../helpers'

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/account',
}))
vi.mock('next-auth/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next-auth/react')>()),
  useSession: () => ({ data: null, status: 'unauthenticated' }),
  signOut: vi.fn(),
}))

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

async function orgMember(userId: string, role: 'OWNER' | 'STAFF') {
  const u = uniq()
  const org = await prisma.organization.create({ data: { name: `ZZ Org ${u}`, slug: `zz-org-${u}`, type: 'GYM' } })
  await prisma.orgMember.create({ data: { organizationId: org.id, userId, role } })
}

async function wholesale(user: { id: string; email: string }, status: 'PENDING' | 'APPROVED' | 'REJECTED', linked = true) {
  await prisma.wholesaleAccount.create({
    data: { email: user.email, userId: linked ? user.id : null, businessName: 'ZZ Wholesale Co', contactName: 'ZZ Contact', status },
  })
}

const render = async (user: { id: string; email: string } | null) => {
  setSession(user)
  const el = await AccountLayout({ children: null })
  return renderToStaticMarkup(el)
}

describe('account menu: portal links', () => {
  it('rule: Membership always; Clubhouse for active members (plain link, never prefetched); Business / Wholesale when they qualify', () => {
    expect(portalLinks({ business: false, member: false, wholesale: false }).map((l) => l.key)).toEqual(['membership'])
    const all = portalLinks({ business: true, member: true, wholesale: true })
    expect(all.map((l) => [l.key, l.href])).toEqual([
      ['membership', '/account/membership'],
      ['clubhouse', '/clubhouse'],
      ['business', '/business'],
      ['wholesale', '/wholesale/portal'],
    ])
    expect(all.find((l) => l.key === 'clubhouse')!.plain).toBe(true)
    expect(all.filter((l) => l.plain).map((l) => l.key)).toEqual(['clubhouse'])
  })

  describe('flags match each portal’s own check', () => {
    let plain: { id: string; email: string }
    beforeAll(async () => {
      plain = await makeUser({ tag: 'portal-plain' })
    })

    it('a plain customer (and a guest) gets none', async () => {
      expect(await getPortalFlags(plain.id)).toEqual({ business: false, member: false, wholesale: false })
      expect(await getPortalFlags(null)).toEqual({ business: false, member: false, wholesale: false })
    })

    it('business: owner and staff both count', async () => {
      const owner = await makeUser({ tag: 'portal-owner' })
      const staff = await makeUser({ tag: 'portal-staff' })
      await orgMember(owner.id, 'OWNER')
      await orgMember(staff.id, 'STAFF')
      expect((await getPortalFlags(owner.id)).business).toBe(true)
      expect((await getPortalFlags(staff.id)).business).toBe(true)
    })

    it('member: only an ACTIVE paid tier', async () => {
      const active = await makeUser({ tag: 'portal-active', tier: 'PLUS' })
      const cancelled = await makeUser({ tag: 'portal-cancel', tier: 'PLUS', status: 'CANCELLED' })
      const none = await makeUser({ tag: 'portal-none' })
      await prisma.membership.create({ data: { userId: none.id, tier: 'NONE', status: 'ACTIVE' } })
      expect((await getPortalFlags(active.id)).member).toBe(true)
      expect((await getPortalFlags(cancelled.id)).member).toBe(false)
      expect((await getPortalFlags(none.id)).member).toBe(false)
    })

    it('wholesale: APPROVED and linked to this login only', async () => {
      const ok = await makeUser({ tag: 'portal-ws-ok' })
      const pending = await makeUser({ tag: 'portal-ws-pend' })
      const unlinked = await makeUser({ tag: 'portal-ws-unlinked' })
      await wholesale(ok, 'APPROVED')
      await wholesale(pending, 'PENDING')
      await wholesale(unlinked, 'APPROVED', false) // same email, not linked: the portal allows status only
      expect((await getPortalFlags(ok.id)).wholesale).toBe(true)
      expect((await getPortalFlags(pending.id)).wholesale).toBe(false)
      expect((await getPortalFlags(unlinked.id)).wholesale).toBe(false)
    })

    it('GET /api/account/portals answers for the signed-in user, privately', async () => {
      const owner = await makeUser({ tag: 'portal-api', tier: 'CLUB' })
      await orgMember(owner.id, 'OWNER')
      setSession(owner)
      const res = await portalsGET()
      expect(res.headers.get('cache-control')).toContain('no-store')
      expect(await res.json()).toEqual({ business: true, member: true, wholesale: false })
      setSession(null)
      expect(await (await portalsGET()).json()).toEqual({ business: false, member: false, wholesale: false })
    })
  })

  it('the account sidebar renders exactly the links the user qualifies for', async () => {
    const plain = await makeUser({ tag: 'portal-r-plain' })
    let html = await render(plain)
    expect(html).toContain('href="/account/membership"')
    expect(html).not.toContain('href="/clubhouse"')
    expect(html).not.toContain('href="/business"')
    expect(html).not.toContain('href="/wholesale/portal"')

    const vip = await makeUser({ tag: 'portal-r-all', tier: 'PREMIUM' })
    await orgMember(vip.id, 'STAFF')
    await wholesale(vip, 'APPROVED')
    html = await render(vip)
    for (const href of ['/account/membership', '/clubhouse', '/business', '/wholesale/portal']) expect(html).toContain(`href="${href}"`)
    expect(html).toContain('Business portal')
    expect(html).toContain('Wholesale portal')
  })
})
