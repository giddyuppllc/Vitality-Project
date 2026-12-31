import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { getTierLabels } from '@/lib/tier-benefits'
import { emailEnabled } from '@/lib/vip/notification-center'
import { ANNOUNCE_TYPE, offerLive, readGallery, readItems, readSocials, readTierValues, valueHeadline, resolveOffer } from '@/lib/vip/partner-network'
import { PAID_TIERS } from '@/lib/vip/access'
import { AnnouncementTable } from '@/components/admin/vip/partner-announcements'
import { PartnerAnnounceForm, PartnerOffersEditor, PartnerProductsEditor, PartnerProfileForm } from '@/components/admin/vip/partner-network-forms'

export const dynamic = 'force-dynamic'

/** Participating-partner profile, products, per-level offers and announcements for one partner. */
export default async function AdminPartnerNetworkPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const partner = await prisma.vipPartner.findUnique({ where: { id } })
  if (!partner) notFound()
  const [profile, products, offers, announcements, labels, emailOn] = await Promise.all([
    prisma.vipPartnerProfile.findUnique({ where: { partnerId: id } }),
    prisma.vipPartnerProduct.findMany({ where: { partnerId: id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.vipPartnerOffer.findMany({ where: { partnerId: id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.vipPartnerAnnouncement.findMany({ where: { partnerId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    getTierLabels(),
    emailEnabled(ANNOUNCE_TYPE),
  ])
  const video = profile?.videoFileId ? await prisma.vipFile.findUnique({ where: { id: profile.videoFileId }, select: { fileName: true } }) : null
  const admins = await prisma.user.findMany({ where: { id: { in: [...new Set(announcements.map((a) => a.createdById))] } }, select: { id: true, email: true } })
  const adminEmail = new Map(admins.map((a) => [a.id, a.email]))
  const blocked = !partner.active
    ? 'Turn the partner on (Active, on the partner page) before announcing it.'
    : profile && !profile.published
      ? 'Publish the profile first — members would open a hidden page.'
      : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/admin/vip/partners/${id}`} className="text-sm text-white/50 hover:text-white">← {partner.name} (points, staff, statements)</Link>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-white/50">Preview as:</span>
          {PAID_TIERS.map((t) => (
            <Link key={t} href={`/admin/vip/partners/${id}/preview?tier=${t}`} className="rounded-lg bg-white/5 px-2.5 py-1 text-white/75 hover:bg-white/10">{labels[t]}</Link>
          ))}
        </span>
      </div>
      <div>
        <h2 className="text-xl font-semibold">{partner.name} — participating partner</h2>
        <p className="text-sm text-white/45">
          Members see it at vitalityproject.vip/rewards/partners/{partner.slug}
          {!partner.active ? ' · the partner is inactive' : profile ? (profile.published ? ' · published' : ' · draft') : ' · listed (no profile yet)'}
        </p>
      </div>

      <PartnerProfileForm
        partnerId={id}
        profile={
          profile
            ? {
                tagline: profile.tagline,
                synopsis: profile.synopsis,
                coverUrl: profile.coverUrl,
                gallery: readGallery(profile.gallery),
                videoFileId: profile.videoFileId,
                videoFileName: video?.fileName ?? null,
                videoUrl: profile.videoUrl,
                contactEmail: profile.contactEmail,
                contactPhone: profile.contactPhone,
                location: profile.location,
                socials: readSocials(profile.socials),
                published: profile.published,
                featured: profile.featured,
                sortOrder: profile.sortOrder,
              }
            : null
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <PartnerOffersEditor
          partnerId={id}
          products={products.map((p) => ({ id: p.id, name: p.name, sku: p.sku }))}
          offers={offers.map((o) => {
            const tv = readTierValues(o.tierValues)
            const summary = PAID_TIERS.filter((t) => tv[t])
              .map((t) => {
                const r = resolveOffer({ ...o, active: true, startsAt: null, endsAt: null }, t)
                return `${labels[t]}: ${r?.mine ? valueHeadline(r.mine) : '—'}`
              })
              .join(' · ')
            return {
              id: o.id,
              title: o.title,
              description: o.description,
              terms: o.terms,
              kind: o.kind,
              redeemMethod: o.redeemMethod,
              redeemUrl: o.redeemUrl,
              code: o.code,
              tierValues: tv,
              items: readItems(o.items),
              startsAt: o.startsAt?.toISOString() ?? null,
              endsAt: o.endsAt?.toISOString() ?? null,
              active: o.active,
              sortOrder: o.sortOrder,
              summary,
              live: offerLive(o),
            }
          })}
        />
        <PartnerProductsEditor
          partnerId={id}
          products={products.map((p) => ({ id: p.id, name: p.name, description: p.description, sku: p.sku, imageUrl: p.imageUrl, linkUrl: p.linkUrl, active: p.active, sortOrder: p.sortOrder }))}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <PartnerAnnounceForm partnerId={id} partnerName={partner.name} lastAnnouncedAt={announcements[0]?.createdAt.toISOString() ?? null} emailSwitchOn={emailOn} blocked={blocked} />
        <div className="glass overflow-x-auto rounded-2xl p-5">
          <h2 className="mb-3 font-semibold">Announcement history</h2>
          {announcements.length === 0 ? (
            <p className="text-sm text-white/40">Not announced yet.</p>
          ) : (
            <AnnouncementTable rows={announcements.map((a) => ({ ...a, by: adminEmail.get(a.createdById) ?? '', levels: a.tiers.map((t) => labels[t as 'CLUB'] ?? t).join(', ') }))} />
          )}
        </div>
      </div>
    </div>
  )
}
