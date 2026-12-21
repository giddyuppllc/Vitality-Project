import Link from 'next/link'
import { Gift } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { EmptyRow, ExportLink, Pager, StatCard, TabLinks, fmtDateTime, hrefWith, tdCls, thCls } from '@/components/admin/list-kit'
import { listReferrals, parseReferralStatus, referralCounts } from '@/lib/admin/referrals-admin'
import { getSiteConfig } from '@/lib/site-settings'
import { formatPrice } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const BADGE = {
  PENDING: { label: 'Waiting for first order', variant: 'warning' },
  REWARDED: { label: 'Rewarded', variant: 'success' },
  BLOCKED: { label: 'Blocked', variant: 'danger' },
  NO_REWARD: { label: 'No reward', variant: 'default' },
} as const

const REASONS: Record<string, string> = {
  same_email: 'Same mailbox as the referrer',
  programme_off: 'Programme was off at first order',
}

export default async function AdminReferralsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const sp = await searchParams
  const status = parseReferralStatus(sp.status)
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1)
  const [list, counts, config] = await Promise.all([listReferrals({ status, page }), referralCounts(), getSiteConfig()])
  const base = '/admin/referrals'
  const { referral } = config

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Gift className="w-6 h-6 text-brand-400" /> Referrals
          </h1>
          <p className="text-white/40 mt-1 max-w-2xl">
            Customer refer-a-friend (not affiliates). Both sides get store credit once, when the friend’s first store order is marked paid.
          </p>
        </div>
        <ExportLink href={hrefWith('/api/admin/referrals', { status, format: 'csv' })} label={status ? 'Export filtered CSV' : 'Export CSV'} />
      </div>

      <div className={`mb-6 rounded-xl border px-4 py-3 text-sm ${referral.enabled ? 'border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-200' : 'border-amber-500/25 bg-amber-500/[0.06] text-amber-200'}`}>
        {referral.enabled
          ? `On: referrer gets ${formatPrice(referral.referrerCents)}, friend gets ${formatPrice(referral.friendCents)}.`
          : 'Off: both rewards are $0, so links do nothing and customers don’t see the programme.'}{' '}
        <Link href="/admin/settings" className="underline underline-offset-2">Change in Settings → Refer a Friend</Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="Friends joined" value={counts.total.toLocaleString()} tone="brand" />
        <StatCard label="Waiting" value={counts.PENDING.toLocaleString()} tone="warn" hint="no paid order yet" />
        <StatCard label="Rewarded" value={counts.REWARDED.toLocaleString()} tone="good" />
        <StatCard label="Credit issued" value={formatPrice(counts.creditCents)} hint="both sides" />
      </div>

      <TabLinks
        active={status ?? 'all'}
        tabs={[
          { key: 'all', label: 'All', href: base, count: counts.total },
          { key: 'PENDING', label: 'Waiting', href: hrefWith(base, { status: 'PENDING' }), count: counts.PENDING },
          { key: 'REWARDED', label: 'Rewarded', href: hrefWith(base, { status: 'REWARDED' }), count: counts.REWARDED },
          { key: 'BLOCKED', label: 'Blocked', href: hrefWith(base, { status: 'BLOCKED' }), count: counts.BLOCKED },
          { key: 'NO_REWARD', label: 'No reward', href: hrefWith(base, { status: 'NO_REWARD' }), count: counts.NO_REWARD },
        ]}
      />

      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[860px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>Joined</th>
              <th className={thCls}>Referrer</th>
              <th className={thCls}>Friend</th>
              <th className={thCls}>Status</th>
              <th className={thCls}>First order</th>
              <th className={`${thCls} text-right`}>Credit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {list.rows.map((r) => {
              const b = BADGE[r.status as keyof typeof BADGE] ?? BADGE.NO_REWARD
              return (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className={`${tdCls} text-white/60 whitespace-nowrap`}>{fmtDateTime(r.createdAt)}</td>
                  <td className={tdCls}>
                    {r.referrer ? <Link href={`/admin/customers/${r.referrerUserId}`} className="hover:text-brand-300 break-all">{r.referrer.email}</Link> : '—'}
                    <p className="text-xs text-white/35 font-mono">{r.code}</p>
                  </td>
                  <td className={tdCls}>
                    {r.referred ? <Link href={`/admin/customers/${r.referredUserId}`} className="hover:text-brand-300 break-all">{r.referred.email}</Link> : '—'}
                  </td>
                  <td className={tdCls}>
                    <Badge variant={b.variant}>{b.label}</Badge>
                    {r.reason ? <p className="text-xs text-white/35 mt-1">{REASONS[r.reason] ?? r.reason}</p> : null}
                  </td>
                  <td className={`${tdCls} text-white/60`}>
                    {r.orderId && r.orderNumber ? <Link href={`/admin/orders/${r.orderId}`} className="hover:text-brand-300">#{r.orderNumber}</Link> : '—'}
                  </td>
                  <td className={`${tdCls} text-right tabular-nums text-white/70`}>
                    {r.status === 'REWARDED' ? `${formatPrice(r.referrerRewardCents)} + ${formatPrice(r.friendRewardCents)}` : '—'}
                  </td>
                </tr>
              )
            })}
            {list.rows.length === 0 && (
              <EmptyRow colSpan={6}>{status ? 'No referrals with this status.' : 'No one has joined through a customer’s referral link yet.'}</EmptyRow>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={list.page} pages={list.pages} href={(n) => hrefWith(base, { status, page: n > 1 ? n : null })} />
    </div>
  )
}
