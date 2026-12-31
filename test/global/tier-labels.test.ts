import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { setDataCacheEnabled, clearDataCache } from '@/lib/data-cache'
import { DEFAULT_TIER_LABELS, TIER_BENEFITS, tierLabelProblem } from '@/lib/membership-tiers'
import { getTierBenefits, getTierLabels } from '@/lib/tier-benefits'
import { GET as tiersGET, PUT as tiersPUT } from '@/app/api/admin/membership/tiers/route'
import { POST as subscribePOST } from '@/app/api/membership/subscribe/route'
import MembershipPage from '@/app/(store)/membership/page'
import { buildPlans, buildTerms } from '@/app/(store)/membership/membership-client'
import VipLanding from '@/app/vip/page'
import { TierBadge } from '@/components/vip/ui'
import { TierLabelsProvider } from '@/components/tier-labels'
import { makeUser, req, setSession } from '../helpers'

// Tier display names are admin-editable (/admin/membership). The keys
// (CLUB/PLUS/PREMIUM) never change; the names customers see do.

const html = (el: unknown) => renderToStaticMarkup(el as ReactElement)
/** Every text node in an element tree, without rendering child components. */
function texts(node: ReactNode, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((n) => texts(n, out))
  else if (isValidElement(node)) texts((node.props as { children?: ReactNode }).children, out)
  else if (typeof node === 'string' || typeof node === 'number') out.push(String(node))
  return out
}
const base = { monthlyPriceCents: 25000, permanentDiscountPct: 15, freePeptideCreditsPerPeriod: 3, freeBacAndSyringes: true, freeShipping: true, monthlyCreditCents: 5000, pointsMultiplierPct: 200, supplyPerks: null, active: true }

describe('tier display names', () => {
  let admin: { id: string; email: string }
  const put = (body: Record<string, unknown>) => {
    setSession({ ...admin, role: 'ADMIN' })
    return tiersPUT(req('http://x', { method: 'PUT', body: { tier: 'PREMIUM', ...base, ...body } }))
  }

  beforeAll(async () => {
    admin = await makeUser({ tag: 'zz-tierlabel-admin', role: 'ADMIN' })
  })
  beforeEach(async () => {
    await prisma.tierBenefitOverride.deleteMany({})
  })
  afterAll(async () => {
    await prisma.tierBenefitOverride.deleteMany({})
    setDataCacheEnabled(null)
  })

  it('defaults are unchanged when nothing is saved', async () => {
    expect(await getTierLabels()).toEqual({ NONE: 'Guest', CLUB: 'Vital', PLUS: 'Vital Plus', PREMIUM: 'Vital Elite' })
    expect(DEFAULT_TIER_LABELS.PREMIUM).toBe('Vital Elite')
    const tiers = await getTierBenefits()
    expect(tiers.PREMIUM.tagline).toBe(TIER_BENEFITS.PREMIUM.tagline)
    // the store membership page reads exactly as before at the defaults
    expect(buildPlans(tiers).map((p) => p.name)).toEqual(['Vital', 'Vital Plus', 'Vital Elite'])
    expect(buildTerms(tiers).credits).toBe('Vital Plus includes 1 free product voucher per paid cycle; Vital Elite includes 3')
  })

  it('validation: empty, too long and duplicate names are refused', async () => {
    expect((await put({ label: '   ' })).status).toBe(400)
    expect((await put({ label: 'Z'.repeat(41) })).status).toBe(400)
    const dup = await put({ label: '  vital plus ' })
    expect(dup.status).toBe(400)
    expect((await dup.json()).error).toMatch(/another tier/)
    expect(await prisma.tierBenefitOverride.count()).toBe(0)
    expect(tierLabelProblem({ CLUB: 'A', PLUS: 'a', PREMIUM: 'B' })).toMatch(/another tier/)
    expect(tierLabelProblem({ CLUB: 'A', PLUS: 'B', PREMIUM: 'C' })).toBeNull()
    // a name equal to the default is stored as "follow the default"
    expect((await put({ label: 'Vital Elite' })).status).toBe(200)
    expect((await prisma.tierBenefitOverride.findUniqueOrThrow({ where: { tier: 'PREMIUM' } })).label).toBeNull()
  })

  it('a rename in admin is audited and shows on the membership page, in member email and in the Clubhouse', async () => {
    setDataCacheEnabled(true)
    clearDataCache()
    expect((await getTierLabels()).PREMIUM).toBe('Vital Elite') // cached now

    const res = await put({ label: '  ZZ Elite  ', tagline: 'ZZ tagline for the top level.' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tier.label).toBe('ZZ Elite')
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'membership.tier.update', entityId: 'PREMIUM' }, orderBy: { createdAt: 'desc' } })
    const meta = (typeof audit.metadata === 'string' ? JSON.parse(audit.metadata) : audit.metadata) as { before: { label: string }; after: { label: string } }
    expect(meta.before.label).toBe('Vital Elite')
    expect(meta.after.label).toBe('ZZ Elite')
    setSession({ ...admin, role: 'ADMIN' })
    expect((await (await tiersGET()).json()).tiers.PREMIUM.label).toBe('ZZ Elite')

    // the cached resolver was invalidated by the save
    expect((await getTierLabels()).PREMIUM).toBe('ZZ Elite')

    // store membership page: the plans it is given carry the new name
    const page = (await MembershipPage()) as ReactElement<{ tiers: Awaited<ReturnType<typeof getTierBenefits>> }>
    expect(page.props.tiers.PREMIUM.label).toBe('ZZ Elite')
    const plans = buildPlans(page.props.tiers)
    expect(plans.find((p) => p.tier === 'PREMIUM')?.name).toBe('ZZ Elite')
    expect(buildTerms(page.props.tiers).credits).toContain('ZZ Elite includes 3')

    // member email: the membership invoice names the plan by its new name
    vi.mocked(sendEmail).mockClear()
    const u = await makeUser({ tag: 'zz-tierlabel-join' })
    setSession(u)
    const r = await subscribePOST(req('/api/membership/subscribe', { body: { tier: 'PREMIUM' } }))
    expect(r.status).toBe(200)
    await vi.waitFor(async () => {
      const log = await prisma.notificationLog.findFirst({ where: { key: 'membership.invoice', userId: u.id } })
      expect(log?.subject).toMatch(/^Activate your ZZ Elite membership/)
    })
    const call = vi.mocked(sendEmail).mock.calls.map((c) => JSON.stringify(c)).find((c) => c.includes('ZZ Elite'))
    expect(call).toBeDefined()
    expect(call).toContain('Activate your ZZ Elite membership')
    expect(call).not.toContain('Vital Elite')
    // the invoice line item follows the rename too (same variant, found by SKU)
    const variants = await prisma.productVariant.findMany({ where: { sku: 'VP-MEM-PREMIUM' } })
    expect(variants).toHaveLength(1)
    expect(variants[0].name).toBe('ZZ Elite')

    // Clubhouse: the public landing's tier cards, and a member's tier badge
    setSession(null)
    const landing = texts(await VipLanding()).join('\n')
    expect(landing).toContain('ZZ Elite')
    expect(landing).toContain('ZZ tagline for the top level.')
    expect(landing).not.toContain('Vital Elite')
    const badge = html(createElement(TierLabelsProvider, { labels: await getTierLabels(), children: createElement(TierBadge, { tier: 'PREMIUM' }) }))
    expect(badge).toContain('ZZ Elite')

    // back to the default name → stored as null, defaults everywhere again
    expect((await put({ label: 'Vital Elite', tagline: TIER_BENEFITS.PREMIUM.tagline })).status).toBe(200)
    expect(await getTierLabels()).toEqual(DEFAULT_TIER_LABELS)
  })
})
