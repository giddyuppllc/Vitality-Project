import Link from 'next/link'
import { Undo2 } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { getSiteConfig } from '@/lib/site-settings'
import { Badge } from '@/components/ui/badge'
import { EmptyRow, ExportLink, TabLinks, buttonCls, fmtDateTime, hrefWith, inputCls, tdCls, thCls } from '@/components/admin/list-kit'
import { OPEN_RETURN_STATUSES, RETURN_REASONS, RETURN_STATUSES, RETURN_STATUS_LABEL, returnStatusVariant, returnsWhere } from '@/lib/returns-admin'
import type { ReturnStatus } from '@prisma/client'

export const dynamic = 'force-dynamic'

export default async function AdminReturnsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const sp = await searchParams
  const status = sp.status ?? 'open'
  const q = (sp.q ?? '').trim()
  const [cfg, where, counts] = await Promise.all([
    getSiteConfig(),
    returnsWhere({ status, q }),
    prisma.returnRequest.groupBy({ by: ['status'], _count: { _all: true } }),
  ])
  const rows = await prisma.returnRequest.findMany({ where, orderBy: { createdAt: 'desc' }, include: { items: true }, take: 200 })
  const orders = await prisma.order.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.orderId))] } }, select: { id: true, orderNumber: true } })
  const num = new Map(orders.map((o) => [o.id, o.orderNumber]))
  const count = (s: ReturnStatus) => counts.find((c) => c.status === s)?._count._all ?? 0
  const openCount = OPEN_RETURN_STATUSES.reduce((n, s) => n + count(s), 0)

  const tabs = [
    { key: 'open', label: 'Open', count: openCount, href: hrefWith('/admin/returns', { q }) },
    ...RETURN_STATUSES.map((s) => ({ key: s, label: RETURN_STATUS_LABEL[s].split(' —')[0], count: count(s), href: hrefWith('/admin/returns', { status: s, q }) })),
    { key: 'all', label: 'All', href: hrefWith('/admin/returns', { status: 'all', q }) },
  ]

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Undo2 className="w-6 h-6 text-brand-400" /> Returns
          </h1>
          <p className="text-white/40 mt-1">Customer return requests. Refunds are issued from the order itself.</p>
        </div>
        <ExportLink href={hrefWith('/api/admin/returns', { status, q })} />
      </div>

      {!cfg.returnsEnabled ? (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 mb-6 text-sm text-white/70" role="note">
          Customers can&apos;t request returns right now — the store&apos;s published policy is all sales final.
          You can switch returns on (and set the window, now {cfg.returnWindowDays} days) in{' '}
          <Link href="/admin/settings" className="text-brand-400 hover:text-brand-300 underline">Settings → Fulfillment</Link>,
          after updating the policy page.
        </div>
      ) : null}

      <TabLinks tabs={tabs} active={status} />

      <form method="get" action="/admin/returns" className="glass rounded-xl flex flex-wrap items-center gap-2 px-4 py-3 mb-4">
        {status !== 'open' ? <input type="hidden" name="status" value={status} /> : null}
        <label htmlFor="ret-q" className="sr-only">Search returns</label>
        <input id="ret-q" type="search" name="q" defaultValue={q} placeholder="Order # or email" className={`${inputCls} flex-1 min-w-[12rem]`} />
        <button type="submit" className={buttonCls}>Search</button>
      </form>

      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>Requested</th>
              <th className={thCls}>Order</th>
              <th className={thCls}>Customer</th>
              <th className={thCls}>Reason</th>
              <th className={`${thCls} text-right`}>Units</th>
              <th className={thCls}>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-white/2 transition-colors">
                <td className={`${tdCls} text-white/60`}>
                  <Link href={`/admin/returns/${r.id}`} className="hover:text-brand-400">{fmtDateTime(r.createdAt)}</Link>
                </td>
                <td className={`${tdCls} font-mono`}>
                  <Link href={`/admin/returns/${r.id}`} className="hover:text-brand-400">{num.get(r.orderId) ?? '—'}</Link>
                </td>
                <td className={`${tdCls} text-white/70`}>{r.email}</td>
                <td className={tdCls}>{RETURN_REASONS[r.reason]}</td>
                <td className={`${tdCls} text-right tabular-nums`}>{r.items.reduce((s, i) => s + i.quantity, 0)}</td>
                <td className={tdCls}>
                  <Badge variant={returnStatusVariant(r.status)}>{RETURN_STATUS_LABEL[r.status].split(' —')[0]}</Badge>
                  {r.restocked ? <span className="ml-2 text-[10px] uppercase tracking-wider text-emerald-300/80">restocked</span> : null}
                </td>
              </tr>
            ))}
            {rows.length === 0 ? <EmptyRow colSpan={6}>{q ? 'No returns match that search.' : 'No return requests in this view.'}</EmptyRow> : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}
