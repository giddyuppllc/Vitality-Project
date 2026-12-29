import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { SUPPLY_CATEGORIES, groupSupplies } from '@/lib/vip/supplies'
import { SupplyForm } from '@/components/admin/vip/supplies-forms'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'

export const dynamic = 'force-dynamic'

const E = '/api/admin/vip/supplies'

/**
 * Clubhouse Supplies: the members-only list of lab-hygiene and sharps-disposal
 * supplies with Amazon affiliate links (vitalityproject.vip/supplies).
 */
export default async function AdminVipSuppliesPage() {
  await requireAdminPage()
  const rows = await prisma.vipSupply.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: 500 })
  const groups = groupSupplies(rows)
  const byId = new Map(rows.map((r) => [r.id, r]))
  const categories = SUPPLY_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_26rem]">
      <div className="glass rounded-2xl p-5">
        <h2 className="mb-1 font-semibold">Supplies</h2>
        <p className="mb-4 text-sm text-white/40">
          Sanitary and research supplies members see on vitalityproject.vip/supplies, each with its Amazon affiliate link. Paste a link when you have
          one; until then the card lists the item without a button. Use Hide to take an item down (it keeps its link and place).
        </p>
        {groups.length === 0 ? (
          <p className="text-sm text-white/40">No supplies yet. Add the first one with the form.</p>
        ) : (
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.key}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/50">{g.label}</h3>
                <ul className="space-y-2">
                  {g.items.map((it, i) => {
                    const r = byId.get(it.id)!
                    return (
                      <li key={r.id} className="rounded-xl bg-white/[0.03] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm">
                            <span className="font-medium">{r.name}</span>{' '}
                            <span className="text-xs text-white/40">
                              · {r.active ? 'shown' : 'hidden'} · {r.affiliateUrl ? 'link set' : 'no link yet'}
                              {r.imageUrl ? ' · picture' : ''}
                            </span>
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {i > 0 && <AdminActionButton endpoint={E} label="↑" body={{ op: 'move', id: r.id, dir: 'up' }} />}
                            {i < g.items.length - 1 && <AdminActionButton endpoint={E} label="↓" body={{ op: 'move', id: r.id, dir: 'down' }} />}
                            <AdminActionButton endpoint={E} label={r.active ? 'Hide' : 'Show'} body={{ op: 'active', id: r.id, active: !r.active }} />
                            <AdminActionButton endpoint={E} tone="danger" label="Delete" confirmText="Delete this supply for good? (Hide keeps it for later.)" body={{ op: 'delete', id: r.id }} />
                          </div>
                        </div>
                        <SupplyForm
                          categories={categories}
                          item={{ id: r.id, name: r.name, category: r.category, description: r.description, affiliateUrl: r.affiliateUrl, imageUrl: r.imageUrl, active: r.active, sortOrder: r.sortOrder }}
                        />
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
      <SupplyForm categories={categories} />
    </div>
  )
}
