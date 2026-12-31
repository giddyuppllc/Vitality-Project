import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { PartnerDirectoryOrder } from '@/components/admin/vip/partner-network-forms'

export const dynamic = 'force-dynamic'

/** The members' partner directory order (featured partners always come first). */
export default async function AdminPartnerDirectoryPage() {
  await requireAdminPage()
  const [partners, profiles] = await Promise.all([prisma.vipPartner.findMany({ orderBy: { name: 'asc' } }), prisma.vipPartnerProfile.findMany()])
  const prof = new Map(profiles.map((p) => [p.partnerId, p]))
  const rows = partners
    .map((p) => {
      const pr = prof.get(p.id)
      return {
        id: p.id,
        name: p.name,
        featured: !!pr?.featured,
        sortOrder: pr?.sortOrder ?? 0,
        status: !p.active ? 'inactive — hidden' : pr ? (pr.published ? 'published' : 'draft — hidden') : 'listed (no profile)',
      }
    })
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  return (
    <div className="glass max-w-3xl space-y-4 rounded-2xl p-5">
      <div>
        <h2 className="font-semibold">Directory order</h2>
        <p className="text-sm text-white/45">The order members see at vitalityproject.vip/rewards/partners. Featured partners are listed first; mark a partner featured on its profile.</p>
      </div>
      <PartnerDirectoryOrder rows={rows.map(({ sortOrder: _s, ...r }) => r)} />
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/admin/vip/partners/${r.id}/network`} className="text-brand-300 hover:text-brand-200">Edit {r.name} profile & offers</Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
