import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { MembershipTier } from '@prisma/client'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { getTierLabels } from '@/lib/tier-benefits'
import { PAID_TIERS } from '@/lib/vip/access'
import { partnerPageFor } from '@/lib/vip/partner-network'
import { PartnerProfileView } from '@/components/vip/partners/partner-profile'

export const dynamic = 'force-dynamic'

const asset = (u: string) => (u.startsWith('/api/vip/media/') ? `/api/admin/vip/partners/asset?u=${encodeURIComponent(u)}` : u)

/** The partner page exactly as a member on the chosen level sees it (drafts included). */
export default async function AdminPartnerPreviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tier?: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const sp = await searchParams
  const tier: MembershipTier = (PAID_TIERS as readonly string[]).includes(sp.tier ?? '') ? (sp.tier as MembershipTier) : 'CLUB'
  const partner = await prisma.vipPartner.findUnique({ where: { id } })
  if (!partner) notFound()
  const [page, labels] = await Promise.all([partnerPageFor(partner, tier, { preview: true, videoSrc: (f) => `/api/admin/vip/partners/asset?file=${f}` }), getTierLabels()])
  if (!page) notFound()
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/admin/vip/partners/${id}/network`} className="text-sm text-white/50 hover:text-white">← Edit {partner.name}</Link>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-white/50">Previewing as:</span>
          {PAID_TIERS.map((t) => (
            <Link key={t} href={`?tier=${t}`} aria-current={t === tier ? 'page' : undefined} className={t === tier ? 'rounded-lg bg-brand-500/30 px-2.5 py-1 text-white' : 'rounded-lg bg-white/5 px-2.5 py-1 text-white/70 hover:bg-white/10'}>
              {labels[t]}
            </Link>
          ))}
        </span>
      </div>
      {(!partner.active || page.profile?.published === false) && (
        <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-2 text-sm text-amber-100">Members cannot see this partner yet ({!partner.active ? 'inactive' : 'draft profile'}).</p>
      )}
      <div className="mx-auto max-w-4xl rounded-2xl bg-[#0b0b0b] p-5">
        <PartnerProfileView page={page} tier={tier} labels={labels} asset={asset} />
      </div>
    </div>
  )
}
