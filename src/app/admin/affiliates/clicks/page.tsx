import Link from 'next/link'
import { ArrowLeft, MousePointerClick } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { prisma } from '@/lib/prisma'
import { EmptyRow, ExportLink, Pager, StatCard, buttonCls, fmtDateTime, hrefWith, inputCls, pct, tdCls, thCls } from '@/components/admin/list-kit'
import { clickFilters, clickStats, clicksByAffiliate, listClicks } from '@/lib/admin/affiliate-clicks'

export const dynamic = 'force-dynamic'

function referrerHost(r: string | null) {
  if (!r) return 'Direct'
  try {
    return new URL(r).host || r
  } catch {
    return r.slice(0, 60)
  }
}

export default async function AffiliateClicksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const f = clickFilters({ get: (k: string) => sp[k] ?? null })
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1)
  const [stats, byAffiliate, log, affiliates] = await Promise.all([
    clickStats(f),
    f.affiliateId ? Promise.resolve([]) : clicksByAffiliate(f),
    listClicks({ ...f, page }),
    prisma.affiliate.findMany({ select: { id: true, code: true, user: { select: { name: true, email: true } } }, orderBy: { code: 'asc' } }),
  ])
  const current = f.affiliateId ? affiliates.find((a) => a.id === f.affiliateId) : null
  const base = '/admin/affiliates/clicks'
  const keep = { affiliateId: f.affiliateId, converted: f.converted, days: f.days }

  return (
    <div>
      <Link href={current ? `/admin/affiliates/${current.id}` : '/admin/affiliates'} className="inline-flex items-center gap-1.5 text-sm text-white/40 hover:text-white mb-4">
        <ArrowLeft className="w-4 h-4" /> {current ? `Back to ${current.code}` : 'All affiliates'}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <MousePointerClick className="w-6 h-6 text-brand-400" /> Affiliate clicks{current ? ` · ${current.code}` : ''}
          </h1>
          <p className="text-white/40 mt-1">Every tracked referral click, where it landed, and whether that visitor went on to order.</p>
        </div>
        <ExportLink href={hrefWith('/api/admin/affiliates/clicks', { ...keep, format: 'csv' })} />
      </div>

      <form method="get" action={base} className="glass rounded-2xl p-4 mb-6 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="ac-aff" className="block text-xs text-white/40 mb-1">Affiliate</label>
          <select id="ac-aff" name="affiliateId" defaultValue={f.affiliateId ?? ''} className={inputCls}>
            <option value="">All affiliates</option>
            {affiliates.map((a) => (
              <option key={a.id} value={a.id}>{a.code} — {a.user.name || a.user.email}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ac-conv" className="block text-xs text-white/40 mb-1">Converted</label>
          <select id="ac-conv" name="converted" defaultValue={f.converted ?? ''} className={inputCls}>
            <option value="">Any</option>
            <option value="yes">Ordered</option>
            <option value="no">Did not order</option>
          </select>
        </div>
        <div>
          <label htmlFor="ac-days" className="block text-xs text-white/40 mb-1">Period</label>
          <select id="ac-days" name="days" defaultValue={f.days ? String(f.days) : ''} className={inputCls}>
            <option value="">All time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="365">Last 12 months</option>
          </select>
        </div>
        <button type="submit" className={buttonCls}>Apply</button>
      </form>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="Clicks" value={stats.total.toLocaleString()} tone="brand" />
        <StatCard label="Unique visitors" value={stats.uniqueVisitors.toLocaleString()} />
        <StatCard label="Converted clicks" value={stats.converted.toLocaleString()} tone="good" />
        <StatCard label="Click → order" value={pct(stats.conversionRate)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {!f.affiliateId && (
          <section className="glass rounded-2xl p-5 overflow-x-auto">
            <h2 className="font-semibold mb-3">By affiliate</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-white/40 uppercase tracking-wider">
                  <th className="pb-2">Affiliate</th>
                  <th className="pb-2 text-right">Clicks</th>
                  <th className="pb-2 text-right">Converted</th>
                  <th className="pb-2 text-right">Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {byAffiliate.map((a) => (
                  <tr key={a.affiliateId}>
                    <td className="py-2">
                      <Link href={hrefWith(base, { ...keep, affiliateId: a.affiliateId })} className="hover:text-brand-400">
                        <span className="font-mono text-brand-400">{a.code}</span> <span className="text-white/50">{a.name}</span>
                      </Link>
                    </td>
                    <td className="py-2 text-right tabular-nums">{a.clicks}</td>
                    <td className="py-2 text-right tabular-nums">{a.converted}</td>
                    <td className="py-2 text-right tabular-nums text-white/60">{pct(a.conversionRate)}</td>
                  </tr>
                ))}
                {byAffiliate.length === 0 && (
                  <tr><td colSpan={4} className="py-6 text-center text-white/35">No clicks in this period.</td></tr>
                )}
              </tbody>
            </table>
          </section>
        )}
        <section className="glass rounded-2xl p-5">
          <h2 className="font-semibold mb-3">Top landing pages</h2>
          {stats.topLandings.length === 0 ? (
            <p className="text-sm text-white/35">No clicks in this period.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {stats.topLandings.map((l) => (
                <li key={l.path} className="flex justify-between gap-3">
                  <span className="truncate text-white/70 font-mono text-xs">{l.path}</span>
                  <span className="tabular-nums">{l.clicks}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>When</th>
              <th className={thCls}>Affiliate</th>
              <th className={thCls}>Landing page</th>
              <th className={thCls}>Came from</th>
              <th className={thCls}>Converted</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {log.rows.map((c) => (
              <tr key={c.id}>
                <td className={`${tdCls} text-white/60 whitespace-nowrap`}>{fmtDateTime(c.createdAt)}</td>
                <td className={tdCls}><span className="font-mono text-brand-400">{c.affiliate.code}</span></td>
                <td className={`${tdCls} font-mono text-xs text-white/70 break-all`}>{c.landingPath ?? <span className="text-white/30">not recorded</span>}</td>
                <td className={`${tdCls} text-white/60`}>{referrerHost(c.referrer)}</td>
                <td className={tdCls}>{c.converted ? <Badge variant="success">Ordered</Badge> : <span className="text-xs text-white/35">No</span>}</td>
              </tr>
            ))}
            {log.rows.length === 0 && <EmptyRow colSpan={5}>No clicks match these filters.</EmptyRow>}
          </tbody>
        </table>
      </div>
      <Pager page={log.page} pages={log.pages} href={(n) => hrefWith(base, { ...keep, page: n > 1 ? n : null })} />
    </div>
  )
}
