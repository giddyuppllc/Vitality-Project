import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { getTierLabels } from '@/lib/tier-benefits'
import { AnnouncementTable } from '@/components/admin/vip/partner-announcements'

export const dynamic = 'force-dynamic'

/** Every "new participating partner" announcement: who sent it, when, to which levels, and how many it reached. */
export default async function AdminPartnerAnnouncementsPage() {
  await requireAdminPage()
  const [rows, labels] = await Promise.all([prisma.vipPartnerAnnouncement.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }), getTierLabels()])
  const [partners, admins] = await Promise.all([
    prisma.vipPartner.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.partnerId))] } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, email: true } }),
  ])
  const pn = new Map(partners.map((p) => [p.id, p.name]))
  const ae = new Map(admins.map((a) => [a.id, a.email]))
  return (
    <div className="glass overflow-x-auto rounded-2xl p-5">
      <h2 className="mb-1 font-semibold">Partner announcements</h2>
      <p className="mb-3 text-sm text-white/45">Send one from a partner’s “Profile & offers” page. The email goes out only when ticked and when “New participating partner” email is on at Clubhouse → Notifications.</p>
      {rows.length === 0 ? (
        <p className="text-sm text-white/40">No announcements yet.</p>
      ) : (
        <AnnouncementTable showPartner rows={rows.map((a) => ({ ...a, partnerName: pn.get(a.partnerId) ?? '', by: ae.get(a.createdById) ?? '', levels: a.tiers.map((t) => labels[t as 'CLUB'] ?? t).join(', ') }))} />
      )}
    </div>
  )
}
