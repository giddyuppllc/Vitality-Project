import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { requireVipPage } from '@/lib/vip/page-gate'
import { getPartnerPage } from '@/lib/vip/partner-network'
import { getTierLabels } from '@/lib/tier-benefits'
import { PartnerProfileView } from '@/components/vip/partners/partner-profile'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Partner' }

/** One participating partner: profile, gallery, video, products and the member's own offer + code. */
export default async function PartnerProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const viewer = await requireVipPage('member')
  const { slug } = await params
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) notFound()
  const [page, labels, acct] = await Promise.all([
    getPartnerPage(slug, viewer.accessTier),
    getTierLabels(),
    prisma.loyaltyAccount.findUnique({ where: { userId: viewer.userId }, select: { points: true } }),
  ])
  if (!page) notFound()
  return (
    <div className="space-y-4">
      <Link href="/rewards/partners" className="vip-focus inline-flex rounded text-sm text-white/55 hover:text-white">← All partners</Link>
      <PartnerProfileView page={page} tier={viewer.accessTier} labels={labels} balance={acct?.points ?? 0} />
    </div>
  )
}
