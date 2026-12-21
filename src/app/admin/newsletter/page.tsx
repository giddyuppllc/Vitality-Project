import { Mail, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  EmptyRow, ExportLink, Pager, StatCard, TabLinks, buttonCls, fmtDateTime, hrefWith, inputCls, tdCls, thCls,
} from '@/components/admin/list-kit'
import { listSubscribers, parseSubscriberStatus, subscriberCounts, subscriberStatus } from '@/lib/admin/newsletter-admin'
import { SubscriberToggle } from './subscriber-toggle'

export const dynamic = 'force-dynamic'

const STATUS_BADGE = {
  confirmed: { label: 'Confirmed', variant: 'success' },
  pending: { label: 'Pending confirm', variant: 'warning' },
  unsubscribed: { label: 'Unsubscribed', variant: 'default' },
} as const

export default async function AdminNewsletterPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams
  const q = (sp.q ?? '').trim()
  const status = parseSubscriberStatus(sp.status)
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1)
  const [list, counts] = await Promise.all([listSubscribers({ q, status, page }), subscriberCounts()])
  const base = '/admin/newsletter'
  const tabHref = (s: string | null) => hrefWith(base, { q, status: s })

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Mail className="w-6 h-6 text-brand-400" /> Newsletter
          </h1>
          <p className="text-white/40 mt-1">
            Footer signups. Only confirmed addresses should get mail; pending ones never clicked their confirm link.
          </p>
        </div>
        <ExportLink href={hrefWith('/api/admin/newsletter', { q, status, format: 'csv' })} label={status || q ? 'Export filtered CSV' : 'Export CSV'} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="Confirmed" value={counts.confirmed.toLocaleString()} tone="good" hint="will receive mail" />
        <StatCard label="Pending" value={counts.pending.toLocaleString()} tone="warn" hint="not confirmed yet" />
        <StatCard label="Unsubscribed" value={counts.unsubscribed.toLocaleString()} />
        <StatCard label="New (30 days)" value={counts.last30.toLocaleString()} tone="brand" hint={`${counts.total.toLocaleString()} all time`} />
      </div>

      <TabLinks
        active={status ?? 'all'}
        tabs={[
          { key: 'all', label: 'All', href: tabHref(null), count: counts.total },
          { key: 'confirmed', label: 'Confirmed', href: tabHref('confirmed'), count: counts.confirmed },
          { key: 'pending', label: 'Pending', href: tabHref('pending'), count: counts.pending },
          { key: 'unsubscribed', label: 'Unsubscribed', href: tabHref('unsubscribed'), count: counts.unsubscribed },
        ]}
      />

      <form method="get" action={base} className="flex flex-wrap gap-2 mb-4">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <label className="sr-only" htmlFor="nl-q">Search subscribers</label>
        <input id="nl-q" name="q" defaultValue={q} placeholder="Search email, name or source" className={`${inputCls} flex-1 min-w-[220px]`} />
        <button type="submit" className={buttonCls}><Search className="w-4 h-4" /> Search</button>
      </form>

      <p className="text-xs text-white/40 mb-2">{list.matching.toLocaleString()} matching</p>
      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>Email</th>
              <th className={thCls}>Name</th>
              <th className={thCls}>Status</th>
              <th className={thCls}>Source</th>
              <th className={thCls}>Signed up</th>
              <th className={`${thCls} text-right`}>Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {list.rows.map((r) => {
              const st = subscriberStatus(r)
              const b = STATUS_BADGE[st]
              return (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className={`${tdCls} font-medium break-all`}>{r.email}</td>
                  <td className={`${tdCls} text-white/60`}>{r.name || '—'}</td>
                  <td className={tdCls}><Badge variant={b.variant}>{b.label}</Badge></td>
                  <td className={`${tdCls} text-white/60`}>{r.source || '—'}</td>
                  <td className={`${tdCls} text-white/60 whitespace-nowrap`}>{fmtDateTime(r.createdAt)}</td>
                  <td className={`${tdCls} text-right`}>
                    <SubscriberToggle id={r.id} email={r.email} unsubscribed={r.unsubscribed} />
                  </td>
                </tr>
              )
            })}
            {list.rows.length === 0 && (
              <EmptyRow colSpan={6}>
                {q || status ? 'No subscribers match these filters.' : 'No one has signed up for the newsletter yet.'}
              </EmptyRow>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={list.page} pages={list.pages} href={(n) => hrefWith(base, { q, status, page: n > 1 ? n : null })} />
    </div>
  )
}
