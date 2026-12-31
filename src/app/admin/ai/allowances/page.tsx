import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { clubTimeZone, getTierAllowances, periodKey } from '@/lib/ai/allowance'
import { EmptyRow, tdCls, thCls } from '@/components/admin/list-kit'
import { MemberFinder, TierAllowanceForm } from '@/components/admin/ai/ai-admin-forms'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'AI tools — Allowances' }

const fmt = (n: number) => n.toLocaleString('en-US')

export default async function AiAllowancesPage() {
  await requireAdminPage()
  const [tiers, labels, overrides, tz] = await Promise.all([
    getTierAllowances(),
    getTierLabels(),
    prisma.aiMemberAllowance.findMany({ orderBy: { updatedAt: 'desc' }, take: 200 }),
    clubTimeZone(),
  ])
  const period = periodKey(new Date(), tz)
  const users = overrides.length ? await prisma.user.findMany({ where: { id: { in: overrides.map((o) => o.userId) } }, select: { id: true, email: true, name: true } }) : []
  const byId = new Map(users.map((u) => [u.id, u]))
  return (
    <div className="space-y-6">
      <TierAllowanceForm initial={tiers} tierLabels={labels} />
      <MemberFinder />
      <div className="glass overflow-x-auto rounded-2xl">
        <h2 className="px-5 pt-4 text-lg font-semibold">Member overrides</h2>
        <table className="mt-2 w-full min-w-[640px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>Member</th>
              <th className={thCls}>Monthly</th>
              <th className={thCls}>Extra this month</th>
              <th className={thCls}>Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {overrides.length === 0 && <EmptyRow colSpan={4}>No member overrides. Find a member above to give them more (or fewer) tokens.</EmptyRow>}
            {overrides.map((o) => {
              const u = byId.get(o.userId)
              return (
                <tr key={o.userId}>
                  <td className={tdCls}>
                    <Link href={`/admin/ai/usage/${o.userId}`} className="text-brand-300 hover:text-brand-200">{u?.email ?? o.userId}</Link>
                  </td>
                  <td className={tdCls}>{o.unlimited ? 'Unlimited' : o.customMonthly === null ? 'Level allowance' : fmt(o.customMonthly)}</td>
                  <td className={tdCls}>{o.extraPeriod === period && o.extraTokens > 0 ? fmt(o.extraTokens) : '—'}</td>
                  <td className={`${tdCls} text-white/60`}>{o.note ?? ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
