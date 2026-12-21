import { Gift, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  EmptyRow, ExportLink, Pager, StatCard, TabLinks, buttonCls, fmtDateTime, hrefWith, inputCls, tdCls, thCls,
} from '@/components/admin/list-kit'
import { giftCounts, listGiftCodes, parseGiftStatus } from '@/lib/gift-codes'
import { formatPrice } from '@/lib/utils'
import { IssueGiftForm } from './issue-form'
import { VoidGiftButton } from './void-button'

export const dynamic = 'force-dynamic'

const BADGE = {
  active: { label: 'Active', variant: 'success' },
  redeemed: { label: 'Redeemed', variant: 'info' },
  void: { label: 'Void', variant: 'default' },
  expired: { label: 'Expired', variant: 'warning' },
} as const

export default async function AdminGiftCodesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams
  const q = (sp.q ?? '').trim()
  const status = parseGiftStatus(sp.status)
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1)
  const [list, counts] = await Promise.all([listGiftCodes({ q, status, page }), giftCounts()])
  const base = '/admin/gift-codes'
  const tabHref = (s: string | null) => hrefWith(base, { q, status: s })

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Gift className="w-6 h-6 text-brand-400" /> Gift codes
          </h1>
          <p className="text-white/40 mt-1 max-w-2xl">
            Codes you issue here turn into store credit when a signed-in shopper enters one in Account → Credits &amp; Rewards. Each works once.
            Gift codes are not sold at checkout: if someone buys one, take the payment as a normal Zelle order, then issue the code here.
          </p>
        </div>
        <ExportLink href={hrefWith('/api/admin/gift-codes', { q, status, format: 'csv' })} label={status || q ? 'Export filtered CSV' : 'Export CSV'} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="Active" value={counts.active.toLocaleString()} tone="good" hint={`${formatPrice(counts.outstandingCents)} outstanding`} />
        <StatCard label="Redeemed" value={counts.redeemed.toLocaleString()} tone="brand" hint={`${formatPrice(counts.redeemedCents)} to credit`} />
        <StatCard label="Expired" value={counts.expired.toLocaleString()} tone="warn" />
        <StatCard label="Void" value={counts.void.toLocaleString()} hint={`${counts.total.toLocaleString()} issued in all`} />
      </div>

      <IssueGiftForm />

      <TabLinks
        active={status ?? 'all'}
        tabs={[
          { key: 'all', label: 'All', href: tabHref(null), count: counts.total },
          { key: 'active', label: 'Active', href: tabHref('active'), count: counts.active },
          { key: 'redeemed', label: 'Redeemed', href: tabHref('redeemed'), count: counts.redeemed },
          { key: 'expired', label: 'Expired', href: tabHref('expired'), count: counts.expired },
          { key: 'void', label: 'Void', href: tabHref('void'), count: counts.void },
        ]}
      />

      <form method="get" action={base} className="flex flex-wrap gap-2 mb-4">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <label className="sr-only" htmlFor="gc-q">Search gift codes</label>
        <input id="gc-q" name="q" defaultValue={q} placeholder="Search code, recipient or note" className={`${inputCls} flex-1 min-w-[220px]`} />
        <button type="submit" className={buttonCls}><Search className="w-4 h-4" /> Search</button>
      </form>

      <p className="text-xs text-white/40 mb-2">{list.matching.toLocaleString()} matching</p>
      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>Code</th>
              <th className={`${thCls} text-right`}>Amount</th>
              <th className={thCls}>Status</th>
              <th className={thCls}>For</th>
              <th className={thCls}>Issued</th>
              <th className={thCls}>Expires</th>
              <th className={thCls}>Redeemed</th>
              <th className={`${thCls} text-right`}>Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {list.rows.map((r) => {
              const b = BADGE[r.status]
              return (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className={`${tdCls} font-mono whitespace-nowrap`}>
                    {r.code}
                    {r.note ? <p className="text-xs text-white/35 font-sans mt-0.5 max-w-[220px] truncate" title={r.note}>{r.note}</p> : null}
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>{formatPrice(r.amountCents)}</td>
                  <td className={tdCls}><Badge variant={b.variant}>{b.label}</Badge></td>
                  <td className={`${tdCls} text-white/60 break-all`}>{r.recipientEmail ?? 'Anyone'}</td>
                  <td className={`${tdCls} text-white/60 whitespace-nowrap`}>{fmtDateTime(r.createdAt)}</td>
                  <td className={`${tdCls} text-white/60 whitespace-nowrap`}>{r.expiresAt ? fmtDateTime(r.expiresAt) : 'Never'}</td>
                  <td className={`${tdCls} text-white/60`}>
                    {r.redeemedAt ? (
                      <>
                        <span className="whitespace-nowrap">{fmtDateTime(r.redeemedAt)}</span>
                        <p className="text-xs text-white/35 break-all">{r.redeemedByEmail ?? ''}</p>
                      </>
                    ) : '—'}
                  </td>
                  <td className={`${tdCls} text-right`}>
                    {r.status === 'active' || r.status === 'expired' ? <VoidGiftButton id={r.id} code={r.code} /> : null}
                  </td>
                </tr>
              )
            })}
            {list.rows.length === 0 && (
              <EmptyRow colSpan={8}>{q || status ? 'No gift codes match these filters.' : 'No gift codes issued yet. Issue one above.'}</EmptyRow>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={list.page} pages={list.pages} href={(n) => hrefWith(base, { q, status, page: n > 1 ? n : null })} />
    </div>
  )
}
