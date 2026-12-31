import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { BadgePercent } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { PAID_TIERS, TIER_BENEFITS } from '@/lib/membership-tiers'
import { getTierBenefits } from '@/lib/tier-benefits'
import { getContentAdmin } from '@/lib/site-content'
import { MembershipManager, type PromoRow, type ProductOption } from './membership-manager'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Membership & promos' }

export default async function MembershipAdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') redirect('/auth/login')
  const { tab } = await searchParams

  const [tiers, promotions, counts, products, content] = await Promise.all([
    getTierBenefits(),
    prisma.promotion.findMany({ include: { items: true }, orderBy: [{ createdAt: 'desc' }] }),
    prisma.membership.groupBy({ by: ['tier'], where: { status: 'ACTIVE', tier: { not: 'NONE' } }, _count: { _all: true } }),
    // Store prices only (never cost): the picker for fixed-price promos.
    prisma.product.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, price: true, memberPrice: true, variants: { orderBy: { price: 'asc' }, select: { id: true, name: true, price: true, memberPrice: true } } },
    }),
    getContentAdmin(),
  ])
  const members = Object.fromEntries(PAID_TIERS.map((t) => [t, 0])) as Record<(typeof PAID_TIERS)[number], number>
  for (const c of counts) if (c.tier !== 'NONE') members[c.tier] = c._count._all

  const promoRows: PromoRow[] = promotions.map((p) => ({
    ...p,
    startsAt: p.startsAt.toISOString(),
    endsAt: p.endsAt.toISOString(),
    grantedAt: p.grantedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    items: p.items.map((i) => ({ productId: i.productId, variantId: i.variantKey || null, priceCents: i.priceCents })),
  }))
  const productOptions: ProductOption[] = products.map((p) => ({ id: p.id, name: p.name, price: p.price, memberPrice: p.memberPrice, variants: p.variants }))

  return (
    <div>
      <h1 className="text-2xl font-bold flex items-center gap-3">
        <BadgePercent className="w-6 h-6 text-brand-400" /> Membership &amp; promos
      </h1>
      <p className="text-white/40 mt-1 mb-6 text-sm max-w-3xl">
        Tier prices and perks, time-boxed promotions, and bulk adjustments to members&apos; accounts. Changes apply to
        checkout, member prices and the membership page at once. To adjust one member, open them under Customers.
      </p>
      <MembershipManager
        initialTiers={tiers}
        defaults={TIER_BENEFITS}
        members={members}
        initialPromotions={promoRows}
        products={productOptions}
        pageCopy={content.filter((c) => c.id.startsWith('membership.'))}
        initialTab={tab === 'promos' || tab === 'bulk' || tab === 'copy' ? tab : 'tiers'}
      />
    </div>
  )
}
