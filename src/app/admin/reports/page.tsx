import Link from 'next/link'
import { BarChart3 } from 'lucide-react'
import { formatPrice } from '@/lib/utils'
import { getVipSettings } from '@/lib/vip/settings'
import { resolveRange, salesReport } from '@/lib/admin/sales-report'
import { localDay } from '@/lib/vip/engagement'
import { ExportLink, StatCard, buttonCls, hrefWith, inputCls, tdCls, thCls } from '@/components/admin/list-kit'

export const dynamic = 'force-dynamic'

const DAY = 86_400_000

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams
  const tz = (await getVipSettings())['vip.timeZone']
  const range = resolveRange(sp.from, sp.to, tz)
  const rep = await salesReport(range)
  const t = rep.totals
  const maxDay = Math.max(1, ...rep.byDay.map((d) => d.gross))
  const csv = (view: string) => hrefWith('/api/admin/reports/sales', { from: range.from, to: range.to, format: 'csv', view })
  // Now, in the store's time zone, for the quick ranges.
  const nowMs = new Date().getTime()
  const today = localDay(new Date(nowMs), tz)
  const back = (n: number) => localDay(new Date(nowMs - n * DAY), tz)
  const quick = [
    { label: 'Last 7 days', from: back(6) },
    { label: 'Last 30 days', from: back(29) },
    { label: 'Last 90 days', from: back(89) },
    { label: 'This year', from: `${today.slice(0, 4)}-01-01` },
  ]
  const showDayTable = rep.byDay.length <= 120

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-brand-400" /> Sales reports
          </h1>
          <p className="text-white/40 mt-1">
            Paid orders from {range.from} to {range.to}. Days are in the store&apos;s time zone ({tz}).
          </p>
        </div>
      </div>

      <form method="get" action="/admin/reports" className="glass rounded-2xl p-4 mb-6 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="rep-from" className="block text-xs text-white/40 mb-1">From</label>
          <input id="rep-from" type="date" name="from" defaultValue={range.from} className={inputCls} />
        </div>
        <div>
          <label htmlFor="rep-to" className="block text-xs text-white/40 mb-1">To</label>
          <input id="rep-to" type="date" name="to" defaultValue={range.to} className={inputCls} />
        </div>
        <button type="submit" className={buttonCls}>Apply</button>
        <div className="flex flex-wrap gap-2 ml-auto">
          {quick.map((q) => {
            const on = q.from === range.from && range.to === today
            return (
              <Link key={q.label} href={hrefWith('/admin/reports', { from: q.from, to: today })} className={`px-3 py-1.5 rounded-lg text-sm border ${on ? 'border-brand-400 bg-brand-500/15 text-white' : 'border-white/10 text-white/60 hover:bg-white/5'}`}>
                {q.label}
              </Link>
            )
          })}
        </div>
      </form>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <StatCard label="Gross sales" value={formatPrice(t.gross)} tone="brand" hint={`${t.orders} paid order${t.orders === 1 ? '' : 's'}`} />
        <StatCard label="Refunds" value={formatPrice(t.refunds)} tone={t.refunds ? 'warn' : undefined} />
        <StatCard label="Net" value={formatPrice(t.net)} tone="good" />
        <StatCard label="Average order" value={formatPrice(t.averageOrder)} hint={`${t.customers} customer${t.customers === 1 ? '' : 's'}`} />
        <StatCard label="Units sold" value={t.units.toLocaleString()} hint={t.memberships ? `${formatPrice(t.memberships)} memberships` : undefined} />
      </div>

      <section className="glass rounded-2xl p-5 mb-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold">Sales by day</h2>
          <ExportLink href={csv('day')} />
        </div>
        {t.orders === 0 && t.refunds === 0 ? (
          <p className="text-sm text-white/35 py-6 text-center">No paid orders in this period.</p>
        ) : (
          <div className="flex items-end gap-[2px] h-40" role="img" aria-label={`Daily gross sales, ${range.from} to ${range.to}`}>
            {rep.byDay.map((d) => (
              <div key={d.day} className="flex-1 h-full flex items-end group relative" title={`${d.day}: ${formatPrice(d.gross)} · ${d.orders} order${d.orders === 1 ? '' : 's'}`}>
                <div className="w-full rounded-t bg-brand-500/70 group-hover:bg-brand-400 transition-colors" style={{ height: `${d.gross ? Math.max(2, (d.gross / maxDay) * 100) : 0}%` }} />
              </div>
            ))}
          </div>
        )}
        {showDayTable && t.orders > 0 ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-white/50 hover:text-white">Show the daily table</summary>
            <div className="overflow-x-auto mt-3">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr className="border-b border-white/5 text-left">
                    <th className={thCls}>Day</th>
                    <th className={`${thCls} text-right`}>Orders</th>
                    <th className={`${thCls} text-right`}>Units</th>
                    <th className={`${thCls} text-right`}>Gross</th>
                    <th className={`${thCls} text-right`}>Refunds</th>
                    <th className={`${thCls} text-right`}>Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {rep.byDay.filter((d) => d.orders || d.refunds).reverse().map((d) => (
                    <tr key={d.day}>
                      <td className={`${tdCls} font-mono`}>{d.day}</td>
                      <td className={`${tdCls} text-right tabular-nums`}>{d.orders}</td>
                      <td className={`${tdCls} text-right tabular-nums`}>{d.units}</td>
                      <td className={`${tdCls} text-right tabular-nums`}>{formatPrice(d.gross)}</td>
                      <td className={`${tdCls} text-right tabular-nums text-white/60`}>{d.refunds ? formatPrice(d.refunds) : '—'}</td>
                      <td className={`${tdCls} text-right tabular-nums font-semibold`}>{formatPrice(d.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <section className="glass rounded-2xl p-5 xl:col-span-3 overflow-x-auto">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold">By product</h2>
            <ExportLink href={csv('product')} />
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-white/40 uppercase tracking-wider">
                <th className="pb-2">Product</th>
                <th className="pb-2">Category</th>
                <th className="pb-2 text-right">Units</th>
                <th className="pb-2 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rep.byProduct.map((p) => (
                <tr key={p.productId}>
                  <td className="py-2"><Link href={`/admin/products/${p.productId}/edit`} className="hover:text-brand-400">{p.name}</Link></td>
                  <td className="py-2 text-white/50">{p.category}</td>
                  <td className="py-2 text-right tabular-nums">{p.units}</td>
                  <td className="py-2 text-right tabular-nums font-semibold">{formatPrice(p.revenue)}</td>
                </tr>
              ))}
              {rep.byProduct.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-white/35">No product sales in this period.</td></tr>}
            </tbody>
          </table>
          <p className="text-xs text-white/30 mt-3">Revenue here is the line price paid before order-level discount codes and shipping.</p>
        </section>
        <section className="glass rounded-2xl p-5 xl:col-span-2 overflow-x-auto">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold">By category</h2>
            <ExportLink href={csv('category')} />
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-white/40 uppercase tracking-wider">
                <th className="pb-2">Category</th>
                <th className="pb-2 text-right">Orders</th>
                <th className="pb-2 text-right">Units</th>
                <th className="pb-2 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rep.byCategory.map((c) => (
                <tr key={c.category}>
                  <td className="py-2">{c.category}</td>
                  <td className="py-2 text-right tabular-nums">{c.orders}</td>
                  <td className="py-2 text-right tabular-nums">{c.units}</td>
                  <td className="py-2 text-right tabular-nums font-semibold">{formatPrice(c.revenue)}</td>
                </tr>
              ))}
              {rep.byCategory.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-white/35">No product sales in this period.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}
