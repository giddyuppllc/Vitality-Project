import Link from 'next/link'
import { ShoppingCart } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { formatPrice } from '@/lib/utils'
import { EmptyRow, ExportLink, StatCard, TabLinks, fmtAge, fmtDateTime, hrefWith, pct, tdCls, thCls } from '@/components/admin/list-kit'
import { listAbandonedCarts } from '@/lib/admin/abandoned-carts'

export const dynamic = 'force-dynamic'

const WINDOWS = [7, 30, 90] as const
type Show = 'all' | 'open' | 'recovered'

export default async function AbandonedCartsPage({ searchParams }: { searchParams: Promise<{ days?: string; show?: string }> }) {
  const sp = await searchParams
  const days = WINDOWS.includes(Number(sp.days) as (typeof WINDOWS)[number]) ? Number(sp.days) : 30
  const show: Show = sp.show === 'open' || sp.show === 'recovered' ? sp.show : 'all'
  const { carts, stats } = await listAbandonedCarts({ days })
  const rows = show === 'open' ? carts.filter((c) => !c.recovered) : show === 'recovered' ? carts.filter((c) => c.recovered) : carts
  const base = '/admin/abandoned-carts'
  // Server-rendered once per request; ages are relative to this moment.
  const now = new Date().getTime()

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ShoppingCart className="w-6 h-6 text-brand-400" /> Abandoned carts
          </h1>
          <p className="text-white/40 mt-1 max-w-2xl">
            Shoppers we know (signed in or gave an email) whose cart sat for over an hour without an order. A cart counts as
            recovered when that shopper ordered within 14 days.
          </p>
        </div>
        <ExportLink href={hrefWith('/api/admin/abandoned-carts', { days, format: 'csv' })} />
      </div>

      <div className="flex flex-wrap gap-2 mb-4 text-sm">
        {WINDOWS.map((d) => (
          <Link
            key={d}
            href={hrefWith(base, { days: d, show: show === 'all' ? null : show })}
            aria-current={d === days ? 'page' : undefined}
            className={`px-3 py-1.5 rounded-lg border ${d === days ? 'border-brand-400 text-white bg-brand-500/15' : 'border-white/10 text-white/60 hover:bg-white/5'}`}
          >
            Last {d} days
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="Abandoned" value={stats.abandoned.toLocaleString()} hint={`${formatPrice(stats.abandonedValue)} in carts`} />
        <StatCard label="Recovered" value={stats.recovered.toLocaleString()} tone="good" hint={`${formatPrice(stats.recoveredValue)} ordered`} />
        <StatCard label="Recovery rate" value={pct(stats.recoveryRate)} tone="brand" />
        <StatCard label="Still open" value={formatPrice(stats.openValue)} tone="warn" hint={`${stats.remindersSent} reminder email${stats.remindersSent === 1 ? '' : 's'} sent`} />
      </div>

      <TabLinks
        active={show}
        tabs={[
          { key: 'all', label: 'All', href: hrefWith(base, { days }), count: carts.length },
          { key: 'open', label: 'Not recovered', href: hrefWith(base, { days, show: 'open' }), count: carts.length - stats.recovered },
          { key: 'recovered', label: 'Recovered', href: hrefWith(base, { days, show: 'recovered' }), count: stats.recovered },
        ]}
      />

      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[860px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>Customer</th>
              <th className={thCls}>Items</th>
              <th className={`${thCls} text-right`}>Value</th>
              <th className={thCls}>Age</th>
              <th className={thCls}>Reminder</th>
              <th className={thCls}>Recovered</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.map((c) => (
              <tr key={c.id} className="hover:bg-white/[0.02] align-top">
                <td className={tdCls}>
                  {c.userId ? (
                    <Link href={`/admin/customers/${c.userId}`} className="font-medium hover:text-brand-400">
                      {c.customerName || c.email || 'Customer'}
                    </Link>
                  ) : (
                    <span className="font-medium">{c.email ?? 'Guest'}</span>
                  )}
                  {c.userId && c.email ? <div className="text-xs text-white/40 break-all">{c.email}</div> : null}
                  {!c.userId ? <div className="text-xs text-white/35">no account</div> : null}
                </td>
                <td className={`${tdCls} text-white/70`}>
                  <ul className="space-y-0.5">
                    {c.lines.slice(0, 4).map((l, i) => (
                      <li key={i}>
                        <span className="text-white/40 tabular-nums">{l.quantity}×</span> {l.name}
                      </li>
                    ))}
                    {c.lines.length > 4 ? <li className="text-xs text-white/40">+{c.lines.length - 4} more</li> : null}
                  </ul>
                </td>
                <td className={`${tdCls} text-right font-semibold tabular-nums`}>{formatPrice(c.subtotal)}</td>
                <td className={`${tdCls} text-white/60 whitespace-nowrap`} title={fmtDateTime(c.abandonedAt)}>
                  {fmtAge(c.abandonedAt, now)}
                </td>
                <td className={tdCls}>
                  {c.reminderSent ? (
                    <Badge variant="info">{c.reminderAt ? `Sent ${fmtDateTime(c.reminderAt)}` : 'Sent'}</Badge>
                  ) : (
                    <span className="text-xs text-white/35">{c.userId ? 'Not sent' : 'No account to remind'}</span>
                  )}
                </td>
                <td className={tdCls}>
                  {c.recoveredOrder ? (
                    <Link href={`/admin/orders/${c.recoveredOrder.id}`} className="inline-flex flex-col">
                      <Badge variant="success">#{c.recoveredOrder.orderNumber}</Badge>
                      <span className="text-xs text-white/40 mt-1">{formatPrice(c.recoveredOrder.total)}</span>
                    </Link>
                  ) : c.recovered ? (
                    <Badge variant="success">Recovered</Badge>
                  ) : (
                    <span className="text-xs text-white/35">No</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <EmptyRow colSpan={6}>
                {carts.length === 0 ? `No abandoned carts in the last ${days} days.` : 'Nothing in this view.'}
              </EmptyRow>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
