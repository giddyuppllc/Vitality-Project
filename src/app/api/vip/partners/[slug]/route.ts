import { NextRequest } from 'next/server'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { getPartnerPage } from '@/lib/vip/partner-network'

export const dynamic = 'force-dynamic'

/** GET /api/vip/partners/:slug — one partner's profile and the offers for the member's level (codes for their own level only). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { slug } = await params
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return vipJson({ error: 'Not found' }, { status: 404 })
  const page = await getPartnerPage(slug, gate.viewer.accessTier)
  if (!page) return vipJson({ error: 'Not found' }, { status: 404 })
  const p = page.partner
  return vipJson({
    partner: { id: p.id, slug: p.slug, name: p.name, logoUrl: p.logoUrl, description: p.description, website: p.website, address: p.address, category: p.category, earnPointsPerDollar: p.earnPointsPerDollar, allowRedemption: p.allowRedemption },
    profile: page.profile
      ? { tagline: page.profile.tagline, synopsis: page.profile.synopsis, coverUrl: page.profile.coverUrl, contactEmail: page.profile.contactEmail, contactPhone: page.profile.contactPhone, location: page.profile.location, featured: page.profile.featured }
      : null,
    gallery: page.gallery,
    socials: page.socials,
    products: page.products.map((x) => ({ id: x.id, name: x.name, description: x.description, sku: x.sku, imageUrl: x.imageUrl, linkUrl: x.linkUrl })),
    offers: page.offers,
    video: page.video,
  })
}
