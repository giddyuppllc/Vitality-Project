import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { synopsisStatusList, type SynopsisStatus } from '@/lib/vip/knowledge/synopses'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const STYLE: Record<SynopsisStatus, string> = {
  missing: 'bg-red-500/15 text-red-200',
  draft: 'bg-amber-400/15 text-amber-200',
  published: 'bg-emerald-400/15 text-emerald-200',
}

export default async function KnowledgeSynopsesPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  await requireAdminPage()
  const { s } = await searchParams
  const rows = await synopsisStatusList()
  const filter = s === 'missing' || s === 'draft' || s === 'published' ? s : ''
  const counts = { missing: 0, draft: 0, published: 0 }
  for (const r of rows) counts[r.status] += 1
  const list = filter ? rows.filter((r) => r.status === filter) : rows
  const fmt = (d: Date | null) => (d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—')

  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="mb-1 font-semibold">Product synopses</h2>
      <p className="mb-4 text-sm text-white/40">
        Every active store product and its member synopsis on the clubhouse library page (vitalityproject.vip/peptides/&lt;slug&gt;). Gaps are listed first.
        Fields left empty fall back to the built-in library entry, when the product has one.
      </p>
      <div className="mb-4 flex flex-wrap gap-1.5 text-sm">
        {[
          { k: '', label: `All (${rows.length})` },
          { k: 'missing', label: `Missing (${counts.missing})` },
          { k: 'draft', label: `Draft (${counts.draft})` },
          { k: 'published', label: `Published (${counts.published})` },
        ].map((f) => (
          <Link
            key={f.k || 'all'}
            href={f.k ? `/admin/vip/knowledge?s=${f.k}` : '/admin/vip/knowledge'}
            className={cn('rounded-lg px-3 py-1.5', filter === f.k ? 'bg-brand-500/20 text-white' : 'bg-white/5 text-white/60 hover:text-white')}
          >
            {f.label}
          </Link>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-white/40">No active products in the store yet.</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-white/40">Nothing in this group.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-white/40">
              <tr>
                <th className="py-2 pr-3 font-medium">Product</th>
                <th className="py-2 pr-3 font-medium">Category</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Last reviewed</th>
                <th className="py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-t border-white/5">
                  <td className="py-2 pr-3 font-medium">{r.name}</td>
                  <td className="py-2 pr-3 text-white/50">{r.category ?? '—'}</td>
                  <td className="py-2 pr-3">
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold capitalize', STYLE[r.status])}>{r.status}</span>
                  </td>
                  <td className="py-2 pr-3 text-white/50">{fmt(r.lastReviewedAt)}</td>
                  <td className="py-2 text-right">
                    <Link href={`/admin/vip/knowledge/synopses/${r.id}`} className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
                      {r.status === 'missing' ? 'Write' : 'Edit'}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
