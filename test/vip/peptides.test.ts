import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { PEPTIDES, dailyPicks, peptideBySlug, storeOffers } from '@/lib/vip/peptides'
import { mintSsoToken } from '@/lib/sso'
import { routeFor } from '@/lib/vip/host'
import { GET as storeSso } from '@/app/api/store-sso/route'
import { GET as vipShop } from '@/app/api/vip/shop/route'
import { makeUser, setSession } from '../helpers'

describe('peptide library content', () => {
  it('19 entries, unique slugs, complete, verified-citation shaped', () => {
    expect(PEPTIDES).toHaveLength(19)
    expect(new Set(PEPTIDES.map((p) => p.slug)).size).toBe(19)
    for (const p of PEPTIDES) {
      expect(p.oneLiner.length).toBeLessThanOrEqual(140)
      expect(p.uniqueFacts.length).toBeGreaterThanOrEqual(3)
      expect(p.researchAreas.length).toBeGreaterThanOrEqual(3)
      expect(p.citations.length).toBeGreaterThanOrEqual(3)
      for (const c of p.citations) expect(c.pmid).toMatch(/^\d{6,9}$/)
    }
  })

  it('stays inside research-use rules: no dosing, administration or use advice', () => {
    // Findings like "dose-dependent" are allowed; amounts, schedules,
    // administration and use advice are not.
    const banned = new RegExp(
      [
        String.raw`\b(dosing|dosage|recommended dose|starting dose|typical dose)\b`,
        String.raw`\b\d+(\.\d+)?\s?(mg|mcg|µg|iu|units?)\s?(\/|per)\s?(day|week|kg|dose|injection)\b`,
        String.raw`\b(reconstitut\w*|inject(ion)? site|subcutaneous(ly)? inject\w*|cycle (on|off)|stack(ing)? with|you should|people use|testimonial)\b`,
      ].join('|'),
      'i',
    )
    for (const p of PEPTIDES) {
      const prose = [p.oneLiner, p.overview, ...p.uniqueFacts, ...p.researchAreas.map((r) => r.summary), p.researchStatus].join(' ')
      expect(prose, p.slug).not.toMatch(banned)
    }
  })
})

describe('daily picks', () => {
  it('five distinct entries, stable for a member for the day, varying between members', () => {
    const day = new Date('2026-12-18T12:00:00Z')
    const a = dailyPicks('user-a', 5, day)
    expect(a).toHaveLength(5)
    expect(new Set(a.map((p) => p.slug)).size).toBe(5)
    expect(dailyPicks('user-a', 5, day).map((p) => p.slug)).toEqual(a.map((p) => p.slug))
    const others = ['b', 'c', 'd', 'e'].map((u) => dailyPicks(`user-${u}`, 5, day).map((p) => p.slug).join())
    expect(others.some((s) => s !== a.map((p) => p.slug).join())).toBe(true)
  })
})

describe('store offers on .vip', () => {
  it('members see their member price, non-members the regular price', async () => {
    const slug = peptideBySlug('retatrutide')!.slug
    await prisma.product.deleteMany({ where: { slug } })
    await prisma.product.create({
      data: { name: 'Retatrutide', slug, description: 'zz', price: 8800, status: 'ACTIVE', variants: { create: [{ name: '20 mg', price: 9500, memberPrice: 6999 }] } },
    })
    expect((await storeOffers([slug], 'PLUS')).get(slug)).toMatchObject({ list: 9500, member: 6999, isMember: true })
    expect((await storeOffers([slug], 'NONE')).get(slug)).toMatchObject({ list: 9500, member: 9500, isMember: false })
  })
})

describe('one account on both sites: .vip → store hand-off', () => {
  const get = (url: string) => new NextRequest(url)

  it('a signed-in member is sent to the store with a single-use token', async () => {
    const u = await makeUser({ tag: 'shop-sso', tier: 'PLUS' })
    setSession(u)
    const res = await vipShop(get('https://vitalityproject.vip/api/vip/shop?to=%2Fproducts%2Fbpc-157'))
    const loc = res.headers.get('location')!
    expect(loc).toMatch(/\/api\/store-sso\?token=.+&callbackUrl=%2Fproducts%2Fbpc-157$/)
  })

  it('signed out → the plain store page; a hostile "to" → /products', async () => {
    setSession(null)
    expect((await vipShop(get('https://vitalityproject.vip/api/vip/shop?to=/products/kpv'))).headers.get('location')).toMatch(/\/products\/kpv$/)
    expect((await vipShop(get('https://vitalityproject.vip/api/vip/shop?to=//evil.example'))).headers.get('location')).toMatch(/\/products$/)
  })

  it('the store consumes the token once: session cookie set, replay refused', async () => {
    const u = await makeUser({ tag: 'store-sso', tier: 'PLUS' })
    const token = mintSsoToken({ sub: u.id, email: u.email })
    const url = `https://vitalityproject.global/api/store-sso?token=${encodeURIComponent(token)}&callbackUrl=%2Fproducts%2Fbpc-157`
    const first = await storeSso(get(url))
    expect(first.status).toBe(307)
    expect(first.headers.get('location')).toBe('/products/bpc-157')
    expect(first.headers.get('set-cookie')).toMatch(/next-auth\.session-token=/)
    const again = await storeSso(get(url))
    expect(again.headers.get('location')).toBe('/products/bpc-157')
    expect(again.headers.get('set-cookie')).toBeNull()
  })

  it('each route answers only on its own host', () => {
    expect(routeFor('vip', '/api/store-sso').kind).toBe('not-found')
    expect(routeFor('global', '/api/store-sso').kind).toBe('next')
    expect(routeFor('global', '/api/vip/shop').kind).toBe('not-found')
    expect(routeFor('vip', '/api/vip/shop').kind).toBe('next')
  })
})
