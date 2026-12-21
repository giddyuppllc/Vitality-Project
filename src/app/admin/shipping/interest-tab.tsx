import Link from 'next/link'
import { EmptyRow, ExportLink, StatCard, fmtDateTime, hrefWith, tdCls, thCls } from '@/components/admin/list-kit'
import { listRegionInterest, regionInterestSummary } from '@/lib/admin/region-interest'

/** /admin/shipping?tab=interest — where shoppers we can't ship to yet are. */
export async function RegionInterestTab({ country }: { country: string | null }) {
  const [summary, rows] = await Promise.all([regionInterestSummary(), listRegionInterest({ country, take: 500 })])
  const max = summary.regions[0]?.count ?? 0
  const base = '/admin/shipping'

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p className="text-white/40 text-sm max-w-2xl">
          Shoppers who asked to be told when we ship to their region (checkout banner). Use it to decide which zone to open next.
        </p>
        <ExportLink href={hrefWith('/api/admin/shipping/interest', { country, format: 'csv' })} label={country ? `Export ${country} (CSV)` : 'Export CSV'} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <StatCard label="Signups" value={summary.total.toLocaleString()} tone="brand" />
        <StatCard label="Unique emails" value={summary.uniqueEmails.toLocaleString()} />
        <StatCard label="Regions" value={summary.regions.length.toLocaleString()} />
      </div>

      <section className="glass rounded-2xl p-5">
        <h2 className="font-semibold mb-4">By region</h2>
        {summary.regions.length === 0 ? (
          <p className="text-sm text-white/35">No one has asked for a new shipping region yet.</p>
        ) : (
          <ul className="space-y-2">
            {summary.regions.map((r) => (
              <li key={r.label} className="grid grid-cols-[minmax(120px,200px)_1fr_auto] items-center gap-3 text-sm">
                <Link href={hrefWith(base, { tab: 'interest', country: r.country })} className="truncate hover:text-brand-400">
                  {r.label}
                </Link>
                <span className="h-2 rounded-full bg-white/5 overflow-hidden" aria-hidden="true">
                  <span className="block h-full rounded-full bg-brand-500" style={{ width: `${max ? Math.max(4, (r.count / max) * 100) : 0}%` }} />
                </span>
                <span className="tabular-nums text-white/70 w-10 text-right">{r.count}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-semibold">{country ? `Signups from ${country}` : 'Latest signups'}</h2>
          {country ? (
            <Link href={hrefWith(base, { tab: 'interest' })} className="text-sm text-white/50 hover:text-white">
              Show all regions
            </Link>
          ) : null}
        </div>
        <div className="glass rounded-2xl overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr className="border-b border-white/5 text-left">
                <th className={thCls}>Email</th>
                <th className={thCls}>Region</th>
                <th className={thCls}>Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={`${tdCls} break-all`}>{r.email}</td>
                  <td className={`${tdCls} text-white/60`}>{r.state ? `${r.country} · ${r.state}` : r.country}</td>
                  <td className={`${tdCls} text-white/60 whitespace-nowrap`}>{fmtDateTime(r.createdAt)}</td>
                </tr>
              ))}
              {rows.length === 0 && <EmptyRow colSpan={3}>No signups{country ? ` from ${country}` : ''} yet.</EmptyRow>}
            </tbody>
          </table>
        </div>
        {rows.length === 500 ? <p className="text-xs text-white/35 mt-2">Showing the latest 500 — the CSV has every row.</p> : null}
      </section>
    </div>
  )
}
