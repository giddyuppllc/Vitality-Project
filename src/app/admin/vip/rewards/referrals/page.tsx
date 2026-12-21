import Link from 'next/link'
import type { Prisma } from '@prisma/client'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { cn, formatDate } from '@/lib/utils'
import { getEarningRule } from '@/lib/vip/earning'

export const dynamic = 'force-dynamic'

const PAGE = 50

type Filter = 'all' | 'paid' | 'member' | 'signed_up'

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'paid', label: 'Points paid' },
  { key: 'member', label: 'Member, not paid' },
  { key: 'signed_up', label: 'Signed up only' },
]

const display = (u: { name: string | null; username: string | null; email: string; vipProfile: { displayName: string | null } | null } | undefined) =>
  u ? u.vipProfile?.displayName || u.name || u.username || u.email : 'Account removed'

/**
 * Member-gets-member referrals: who referred whom, where each one stands and
 * the points paid (lib/vip/referrals.ts). Read-only — the award is paid
 * automatically when the referred person's first membership invoice is
 * marked paid.
 */
export default async function AdminReferralsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  await requireAdminPage()
  const sp = await searchParams
  const filter: Filter = FILTERS.some((f) => f.key === sp.status) ? (sp.status as Filter) : 'all'
  const page = Math.max(1, Math.min(10_000, Number.parseInt(sp.page ?? '1', 10) || 1))

  // "Member" = the referred person's first membership payment is confirmed
  // (the award is normally paid at that moment; unpaid = the rule was off).
  const memberIds =
    filter === 'member' || filter === 'signed_up'
      ? (
          await prisma.membership.findMany({
            where: {
              paymentConfirmedAt: { not: null },
              userId: { in: (await prisma.vipReferral.findMany({ where: { awardedAt: null }, select: { referredUserId: true } })).map((r) => r.referredUserId) },
            },
            select: { userId: true },
          })
        ).map((m) => m.userId)
      : []
  const where: Prisma.VipReferralWhereInput =
    filter === 'paid'
      ? { awardedAt: { not: null } }
      : filter === 'member'
        ? { awardedAt: null, referredUserId: { in: memberIds } }
        : filter === 'signed_up'
          ? { awardedAt: null, referredUserId: { notIn: memberIds } }
          : {}

  const since30 = new Date(Date.now() - 30 * 86400e3)
  const [rows, total, all, paid, top, rule, invites30] = await Promise.all([
    prisma.vipReferral.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * PAGE, take: PAGE }),
    prisma.vipReferral.count({ where }),
    prisma.vipReferral.count(),
    prisma.vipReferral.count({ where: { awardedAt: { not: null } } }),
    prisma.vipReferral.groupBy({ by: ['referrerUserId'], _count: { _all: true }, orderBy: { _count: { referrerUserId: 'desc' } }, take: 5 }),
    getEarningRule('vip.points.referral'),
    prisma.vipInvite.count({ where: { status: 'SENT', createdAt: { gte: since30 } } }),
  ])
  const pointsPaidAgg = await prisma.loyaltyTransaction.aggregate({ where: { idempotencyKey: { startsWith: 'referral:' } }, _sum: { points: true } })
  const ids = [...new Set([...rows.flatMap((r) => [r.referrerUserId, r.referredUserId]), ...top.map((t) => t.referrerUserId)])]
  const [users, txs] = await Promise.all([
    ids.length
      ? prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, email: true, name: true, username: true, vipProfile: { select: { displayName: true } }, membership: { select: { status: true, paymentConfirmedAt: true } } },
        })
      : Promise.resolve([]),
    prisma.loyaltyTransaction.findMany({ where: { id: { in: rows.map((r) => r.awardTxnId).filter((x): x is string => !!x) } }, select: { id: true, points: true } }),
  ])
  const byId = new Map(users.map((u) => [u.id, u]))
  const txPts = new Map(txs.map((t) => [t.id, t.points]))
  const pages = Math.max(1, Math.ceil(total / PAGE))
  const href = (p: number, f: Filter = filter) => `/admin/vip/rewards/referrals?${new URLSearchParams({ ...(f !== 'all' ? { status: f } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Referrals', all.toLocaleString('en-US')],
          ['Points paid out', `${(pointsPaidAgg._sum.points ?? 0).toLocaleString('en-US')} (${paid} referrals)`],
          ['Award per referral', rule > 0 ? `${rule.toLocaleString('en-US')} pts` : 'off'],
          ['Invites emailed, 30 days', invites30.toLocaleString('en-US')],
        ].map(([k, v]) => (
          <div key={k} className="glass rounded-2xl p-4">
            <p className="text-xs uppercase tracking-wider text-white/40">{k}</p>
            <p className="mt-1 text-xl font-bold tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      {top.length > 0 && (
        <section className="glass rounded-2xl p-5" aria-labelledby="top-h">
          <h2 id="top-h" className="mb-3 font-semibold">Top referrers</h2>
          <ol className="grid gap-2 sm:grid-cols-5">
            {top.map((t, i) => (
              <li key={t.referrerUserId} className="rounded-xl bg-white/[0.03] p-3 text-sm">
                <p className="text-xs text-white/40">#{i + 1}</p>
                <Link href={`/admin/vip/members/${t.referrerUserId}`} className="block truncate font-medium hover:underline">{display(byId.get(t.referrerUserId))}</Link>
                <p className="text-xs text-white/50">{t._count._all} referred</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="glass overflow-hidden rounded-2xl">
        <nav className="flex flex-wrap gap-1.5 border-b border-white/5 p-3" aria-label="Filter referrals">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={href(1, f.key)}
              aria-current={f.key === filter ? 'page' : undefined}
              className={cn('rounded-lg px-3 py-1.5 text-xs font-medium', f.key === filter ? 'bg-brand-500/20 text-brand-100' : 'bg-white/5 text-white/60 hover:text-white')}
            >
              {f.label}
            </Link>
          ))}
        </nav>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wider text-white/40">
                <th className="px-4 py-3">Referred by</th>
                <th className="px-4 py-3">New person</th>
                <th className="px-4 py-3">Signed up</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Points paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-white/30">
                    {all === 0 ? 'Nobody has joined with a member’s invite link yet.' : 'No referrals match this filter.'}
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const referred = byId.get(r.referredUserId)
                const st = r.awardedAt ? 'Points paid' : referred?.membership?.paymentConfirmedAt ? 'Member · award not paid' : 'Signed up · first payment pending'
                return (
                  <tr key={r.id} data-testid="referral-row">
                    <td className="px-4 py-3">
                      <Link href={`/admin/vip/members/${r.referrerUserId}`} className="font-medium hover:underline">{display(byId.get(r.referrerUserId))}</Link>
                      <p className="text-xs text-white/40">code {r.code}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/vip/members/${r.referredUserId}`} className="font-medium hover:underline">{display(referred)}</Link>
                      <p className="text-xs text-white/40">{referred?.email}</p>
                    </td>
                    <td className="px-4 py-3 text-white/70">{formatDate(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', r.awardedAt ? 'bg-emerald-500/15 text-emerald-200' : 'bg-white/5 text-white/60')}>{st}</span>
                      {r.awardedAt && <p className="mt-0.5 text-xs text-white/35">{formatDate(r.awardedAt)}</p>}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-300">
                      {r.awardTxnId ? (txPts.get(r.awardTxnId) ?? 0).toLocaleString('en-US') : <span className="text-white/35">0</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <nav className="flex items-center justify-between border-t border-white/5 p-3 text-sm" aria-label="Pages">
            {page > 1 ? <Link href={href(page - 1)} className="text-brand-300 hover:underline">Newer</Link> : <span />}
            <span className="text-white/40">Page {page} of {pages}</span>
            {page < pages ? <Link href={href(page + 1)} className="text-brand-300 hover:underline">Older</Link> : <span />}
          </nav>
        )}
      </div>
    </div>
  )
}
