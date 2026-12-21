import Link from 'next/link'
import { BarChart3 } from 'lucide-react'
import { formatPrice } from '@/lib/utils'
import { getVipSettings } from '@/lib/vip/settings'
import { resolveRange, salesReport } from '@/lib/admin/sales-report'
import { localDay } from '@/lib/vip/engagement'
import { ExportLink, StatCard, buttonCls, hrefWith, inputCls, pct, tdCls, thCls } from '@/components/admin/list-kit'
import { addMonths, cohortReport } from '@/lib/admin/cohort-report'
import { refundRows, taxByState } from '@/lib/admin/finance-exports'

export const dynamic = 'force-dynamic'

const DAY = 86_400_000

const COHORT_SPANS = [6, 12, 24] as const

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; cohorts?: string }> }) {
  const sp = await searchParams
  const tz = (await getVipSettings())['vip.timeZone']
  const range = resolveRange(sp.from, sp.to, tz)
  const cohortMonths = COHORT_SPANS.find((n) => String(n) === sp.cohorts) ?? 12
  const [rep, cohorts, taxRows, refunds] = await Promise.all([
    salesReport(range),
    cohortReport({ timeZone: tz, months: cohortMonths }),
    taxByState(range),
    refundRows(range),
  ])
  const taxTotal = taxRows.reduce((s, r) => s + r.tax, 0)
  const refundTotal = refunds.reduce((s, r) => s + r.amount, 0)
  const maxOffset = Math.max(0, ...cohorts.cohorts.map((c) => c.cells.length - 1))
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

      {/* Accounting exports: same date range as above */}
      <section className="glass rounded-2xl p-5 mt-6" aria-labelledby="acct-h">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 id="acct-h" className="font-semibold">Refunds &amp; tax</h2>
            <p className="text-xs text-white/40 mt-0.5">{range.from} to {range.to}, store time zone.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ExportLink href={hrefWith('/api/admin/reports/refunds', { from: range.from, to: range.to })} label="Refunds CSV" />
            <ExportLink href={hrefWith('/api/admin/reports/tax', { from: range.from, to: range.to })} label="Tax by state CSV" />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div>
            <p className="text-xs uppercase tracking-wider text-white/40">Refunds recorded</p>
            <p className="text-2xl font-bold tabular-nums mt-1">{formatPrice(refundTotal)}</p>
            <p className="text-xs text-white/35 mt-1">{refunds.length} refund{refunds.length === 1 ? '' : 's'}</p>
            <p className="text-xs uppercase tracking-wider text-white/40 mt-4">Tax collected</p>
            <p className="text-2xl font-bold tabular-nums mt-1">{formatPrice(taxTotal)}</p>
            <p className="text-xs text-white/35 mt-1">On paid orders placed in the range.</p>
          </div>
          <div className="lg:col-span-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-white/40 uppercase tracking-wider">
                  <th className="pb-2">Ship-to state</th>
                  <th className="pb-2 text-right">Orders</th>
                  <th className="pb-2 text-right">Taxable subtotal</th>
                  <th className="pb-2 text-right">Tax</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {taxRows.slice(0, 12).map((r) => (
                  <tr key={r.state}>
                    <td className="py-2">{r.state}</td>
                    <td className="py-2 text-right tabular-nums">{r.orders}</td>
                    <td className="py-2 text-right tabular-nums">{formatPrice(r.taxable)}</td>
                    <td className="py-2 text-right tabular-nums font-semibold">{formatPrice(r.tax)}</td>
                  </tr>
                ))}
                {taxRows.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-white/35">No paid orders in this period.</td></tr>}
              </tbody>
            </table>
            {taxRows.length > 12 ? <p className="text-xs text-white/30 mt-2">Top 12 shown; the CSV has every state.</p> : null}
          </div>
        </div>
      </section>

      {/* Repeat purchase / cohorts: by month of first order, not the date range */}
      <section className="glass rounded-2xl p-5 mt-6" aria-labelledby="cohort-h">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 id="cohort-h" className="font-semibold">Repeat customers &amp; cohorts</h2>
            <p className="text-xs text-white/40 mt-0.5">
              Customers grouped by the month of their first paid order ({cohorts.window.from} to {cohorts.window.to}); each column is months since. Membership invoices are left out.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {COHORT_SPANS.map((n) => (
              <Link
                key={n}
                href={hrefWith('/admin/reports', { from: sp.from, to: sp.to, cohorts: n === 12 ? null : n })}
                className={`px-3 py-1.5 rounded-lg text-sm border ${n === cohortMonths ? 'border-brand-400 bg-brand-500/15 text-white' : 'border-white/10 text-white/60 hover:bg-white/5'}`}
              >
                {n} months
              </Link>
            ))}
            <ExportLink href={hrefWith('/api/admin/reports/cohorts', { months: cohortMonths, format: 'csv' })} />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <StatCard label="New customers" value={cohorts.customers.toLocaleString()} hint={`first order in the last ${cohortMonths} months`} />
          <StatCard label="Came back" value={cohorts.repeatCustomers.toLocaleString()} hint="placed a second paid order" tone="good" />
          <StatCard label="Repeat-purchase rate" value={pct(cohorts.repeatRate)} tone="brand" />
          <StatCard
            label="Time to 2nd order"
            value={cohorts.secondOrder.medianDays === null ? '—' : `${cohorts.secondOrder.medianDays} days`}
            hint={cohorts.secondOrder.averageDays === null ? 'no repeat orders yet' : `median · average ${cohorts.secondOrder.averageDays} days`}
          />
        </div>

        {cohorts.customers === 0 ? (
          <p className="text-sm text-white/35 py-6 text-center">No first orders in this window yet.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[640px]">
                <caption className="sr-only">Share of each first-order cohort that bought again, by months since first order</caption>
                <thead>
                  <tr className="text-left text-white/40 uppercase tracking-wider">
                    <th className="pb-2 pr-3">First order</th>
                    <th className="pb-2 pr-3 text-right">Customers</th>
                    <th className="pb-2 pr-3 text-right">Revenue</th>
                    {Array.from({ length: maxOffset + 1 }, (_, k) => (
                      <th key={k} className="pb-2 px-1 text-center font-medium">M{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...cohorts.cohorts].reverse().map((c) => (
                    <tr key={c.month}>
                      <td className="py-1 pr-3 font-mono text-white/70">{c.month}</td>
                      <td className="py-1 pr-3 text-right tabular-nums">{c.customers}</td>
                      <td className="py-1 pr-3 text-right tabular-nums text-white/60">{formatPrice(c.revenue)}</td>
                      {Array.from({ length: maxOffset + 1 }, (_, k) => {
                        const cell = c.cells[k]
                        if (!cell) return <td key={k} className="py-1 px-1" />
                        const share = c.customers ? cell.customers / c.customers : 0
                        return (
                          <td key={k} className="py-1 px-1">
                            <div
                              className="rounded-md text-center py-1.5 tabular-nums"
                              style={{ background: c.customers ? `rgba(98,112,242,${0.08 + share * 0.72})` : 'rgba(255,255,255,0.03)' }}
                              title={`${addMonths(c.month, k)}: ${cell.customers} of ${c.customers} customers bought · ${formatPrice(cell.revenue)}`}
                            >
                              {c.customers ? `${Math.round(share * 100)}%` : '—'}
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-5">
              <p className="text-xs uppercase tracking-wider text-white/40 mb-2">When the second order came</p>
              <div className="flex flex-wrap gap-2">
                {cohorts.secondOrder.buckets.map((b) => (
                  <span key={b.label} className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm">
                    {b.label}: <span className="font-semibold tabular-nums">{b.customers}</span>
                  </span>
                ))}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
