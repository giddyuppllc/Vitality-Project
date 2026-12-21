import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { getTierLabels } from '@/lib/tier-benefits'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'

export const dynamic = 'force-dynamic'

const M = '/api/admin/vip/moderation'

/**
 * Community suspensions. Membership itself (tier, status, billing) is managed
 * where it always was — /admin/members. Suspension here only removes the
 * community (feed, comments, directory); classroom/events/rewards remain.
 */
export default async function AdminVipMembersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const tierNames = await getTierLabels()
  await requireAdminPage()
  const { q } = await searchParams
  const term = q?.trim()
  const users = await prisma.user.findMany({
    where: {
      AND: [
        { OR: [{ membership: { tier: { not: 'NONE' } } }, { vipProfile: { isNot: null } }] },
        term
          ? {
              OR: [
                { email: { contains: term, mode: 'insensitive' } },
                { name: { contains: term, mode: 'insensitive' } },
                { username: { contains: term, mode: 'insensitive' } },
              ],
            }
          : {},
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: {
      id: true,
      email: true,
      name: true,
      membership: { select: { tier: true, status: true } },
      vipProfile: { select: { displayName: true, suspendedAt: true, suspendedReason: true, suspendedUntil: true, bannedAt: true } },
      _count: { select: { vipPosts: true, vipComments: true } },
    },
  })

  return (
    <div className="glass overflow-hidden rounded-2xl">
      <form method="get" className="border-b border-white/5 p-4">
        <input
          name="q"
          defaultValue={q ?? ''}
          placeholder="Search by email, name or username..."
          className="w-full rounded-xl border border-white/10 bg-dark-700 px-4 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
      </form>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wider text-white/40">
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Membership</th>
              <th className="px-4 py-3">Activity</th>
              <th className="px-4 py-3">Community</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {users.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-white/30">No members match.</td>
              </tr>
            )}
            {users.map((u) => {
              const suspended = !!u.vipProfile?.suspendedAt
              return (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <Link href={`/admin/vip/members/${u.id}`} className="font-medium hover:underline">{u.vipProfile?.displayName || u.name || '—'}</Link>
                    <p className="text-xs text-white/40">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 text-white/70">
                    {u.membership ? `${tierNames[u.membership.tier]} · ${u.membership.status}` : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-white/50">
                    {u._count.vipPosts} posts · {u._count.vipComments} comments
                  </td>
                  <td className="px-4 py-3">
                    {suspended ? (
                      <div className="space-y-1">
                        <p className="text-xs text-amber-300">
                          {u.vipProfile?.bannedAt ? 'Banned' : 'Suspended'} {formatDate(u.vipProfile!.suspendedAt!)}
                          {u.vipProfile?.suspendedUntil ? ` until ${formatDate(u.vipProfile.suspendedUntil)}` : ''}
                          {u.vipProfile?.suspendedReason ? ` — ${u.vipProfile.suspendedReason}` : ''}
                        </p>
                        {u.vipProfile?.bannedAt ? (
                          <AdminActionButton endpoint={M} tone="primary" label="Lift ban" body={{ action: 'unban_member', userId: u.id }} />
                        ) : (
                          <AdminActionButton endpoint={M} tone="primary" label="Lift suspension" body={{ action: 'unsuspend_member', userId: u.id }} />
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <AdminActionButton
                          endpoint={M}
                          label="Warn"
                          body={{ action: 'warn_member', userId: u.id }}
                          prompt={{ field: 'notice', question: 'What should the member be told? (they see this)' }}
                        />
                        <AdminActionButton
                          endpoint={M}
                          label="Suspend 7 days"
                          confirmText="Pause this member's community access for 7 days? They keep classroom, events and rewards."
                          prompt={{ field: 'notice', question: 'What should the member be told? (they see this)' }}
                          body={{ action: 'suspend_member', userId: u.id, days: 7 }}
                        />
                        <AdminActionButton
                          endpoint={M}
                          tone="danger"
                          label="Suspend"
                          confirmText="Suspend this member from the community until you lift it? They keep classroom, events and rewards."
                          prompt={{ field: 'notice', question: 'What should the member be told? (they see this)' }}
                          body={{ action: 'suspend_member', userId: u.id }}
                        />
                        <AdminActionButton
                          endpoint={M}
                          tone="danger"
                          label="Ban"
                          confirmText="Remove this member from the community for good? Their posts and comments are hidden (restored if you lift the ban). Membership is not affected."
                          prompt={{ field: 'notice', question: 'What should the member be told? (they see this)' }}
                          body={{ action: 'ban_member', userId: u.id }}
                        />
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
