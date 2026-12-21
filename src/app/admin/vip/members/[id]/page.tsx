import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Award, CalendarCheck, Mail, Shield, Sparkles, UserPlus } from 'lucide-react'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { getTierLabels } from '@/lib/tier-benefits'
import { pointsBalance } from '@/lib/vip/points'
import { lifetimeEarned } from '@/lib/vip/badges'
import { formatMemberNumber } from '@/lib/vip/member-card'
import { PRESET_BADGES, isAutomaticBadge } from '@/lib/vip/badge-admin'
import { attended } from '@/lib/vip/attendance'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'
import { BadgeAwardForm } from '@/components/admin/vip/badge-award-form'

export const dynamic = 'force-dynamic'

const name = (u: { name: string | null; username: string | null; vipProfile: { displayName: string | null } | null } | null | undefined) =>
  u?.vipProfile?.displayName || u?.name || u?.username || 'Member'

/**
 * One member's clubhouse record for the team: membership, points, badges
 * (award / revoke), referrals, sessions attended, invites and moderation
 * history. Membership itself (tier, billing) stays on /admin/members.
 */
export default async function AdminVipMemberPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const since30 = new Date(Date.now() - 30 * 86400e3)
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      name: true,
      username: true,
      createdAt: true,
      membership: { select: { tier: true, status: true, paymentConfirmedAt: true, startedAt: true } },
      vipProfile: { select: { displayName: true, suspendedAt: true, suspendedUntil: true, bannedAt: true, deactivatedAt: true } },
      _count: { select: { vipPosts: true, vipComments: true } },
    },
  })
  if (!user) notFound()
  const [tierNames, balance, lifetime, card, badges, referredBy, referred, attendance, actions, invites30, invitesAll] = await Promise.all([
    getTierLabels(),
    pointsBalance(id),
    lifetimeEarned(id),
    prisma.vipMemberCard.findUnique({ where: { userId: id }, select: { memberNumber: true } }),
    prisma.vipUserBadge.findMany({ where: { userId: id }, orderBy: { awardedAt: 'desc' } }),
    prisma.vipReferral.findUnique({ where: { referredUserId: id } }),
    prisma.vipReferral.findMany({ where: { referrerUserId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.vipEventAttendance.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 20, include: { event: { select: { id: true, title: true, startsAt: true } } } }),
    prisma.vipModerationAction.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 10 }),
    prisma.vipInvite.count({ where: { senderId: id, status: 'SENT', createdAt: { gte: since30 } } }),
    prisma.vipInvite.count({ where: { senderId: id, status: 'SENT' } }),
  ])
  const otherIds = [...new Set([...(referredBy ? [referredBy.referrerUserId] : []), ...referred.map((r) => r.referredUserId)])]
  const [others, awardTx] = await Promise.all([
    otherIds.length
      ? prisma.user.findMany({
          where: { id: { in: otherIds } },
          select: { id: true, name: true, username: true, vipProfile: { select: { displayName: true } }, membership: { select: { status: true, paymentConfirmedAt: true } } },
        })
      : Promise.resolve([]),
    prisma.loyaltyTransaction.findMany({ where: { id: { in: referred.map((r) => r.awardTxnId).filter((x): x is string => !!x) } }, select: { id: true, points: true } }),
  ])
  const byId = new Map(others.map((o) => [o.id, o]))
  const txPts = new Map(awardTx.map((t) => [t.id, t.points]))
  const status = user.vipProfile?.bannedAt
    ? 'Banned from the community'
    : user.vipProfile?.suspendedAt
      ? `Suspended${user.vipProfile.suspendedUntil ? ` until ${formatDate(user.vipProfile.suspendedUntil)}` : ''}`
      : user.vipProfile?.deactivatedAt
        ? 'Profile paused by the member'
        : 'Active in the community'
  const have = badges.map((b) => b.badgeKey)
  const B = `/api/admin/vip/members/${id}/badges`

  return (
    <div className="space-y-5">
      <Link href="/admin/vip/members" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All members
      </Link>

      <div className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{name(user)}</h2>
            <p className="text-sm text-white/50">{user.email}</p>
            <p className="mt-1 text-xs text-white/40">
              {user.membership ? `${tierNames[user.membership.tier]} · ${user.membership.status}` : 'No membership'}
              {card ? ` · member ${formatMemberNumber(card.memberNumber)}` : ''}
              {' · '}account since {formatDate(user.createdAt)}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs text-white/70">
            <Shield className="h-3.5 w-3.5" aria-hidden="true" /> {status}
          </span>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Points balance', balance.toLocaleString('en-US')],
            ['Lifetime earned', lifetime.toLocaleString('en-US')],
            ['Posts · comments', `${user._count.vipPosts} · ${user._count.vipComments}`],
            ['Invites emailed', `${invitesAll} (${invites30} in 30 days)`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-white/[0.03] p-3">
              <dt className="text-xs uppercase tracking-wider text-white/40">{k}</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="glass rounded-2xl p-5" aria-labelledby="badges-h">
          <h3 id="badges-h" className="flex items-center gap-2 font-semibold">
            <Award className="h-4 w-4 text-brand-300" aria-hidden="true" /> Badges
          </h3>
          {badges.length === 0 ? (
            <p className="mt-3 text-sm text-white/40">No badges yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/5">
              {badges.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{b.label}</p>
                    <p className="text-xs text-white/40">
                      {formatDate(b.awardedAt)} · {isAutomaticBadge(b.badgeKey) ? 'automatic' : 'team'}
                    </p>
                  </div>
                  <AdminActionButton
                    endpoint={B}
                    tone="danger"
                    label="Revoke"
                    confirmText={
                      isAutomaticBadge(b.badgeKey)
                        ? `Revoke “${b.label}”? It is automatic, so it comes back if the member still qualifies.`
                        : `Revoke “${b.label}”?`
                    }
                    body={{ op: 'revoke', badgeKey: b.badgeKey }}
                  />
                </li>
              ))}
            </ul>
          )}
          <BadgeAwardForm userId={id} presets={PRESET_BADGES} have={have} />
        </section>

        <section className="glass rounded-2xl p-5" aria-labelledby="ref-h">
          <h3 id="ref-h" className="flex items-center gap-2 font-semibold">
            <UserPlus className="h-4 w-4 text-brand-300" aria-hidden="true" /> Referrals
          </h3>
          <p className="mt-2 text-sm text-white/60">
            {referredBy ? (
              <>
                Referred by{' '}
                <Link href={`/admin/vip/members/${referredBy.referrerUserId}`} className="text-brand-300 hover:underline">
                  {name(byId.get(referredBy.referrerUserId))}
                </Link>{' '}
                on {formatDate(referredBy.createdAt)}
              </>
            ) : (
              'Joined without a referral.'
            )}
          </p>
          {referred.length === 0 ? (
            <p className="mt-3 text-sm text-white/40">Has not referred anyone yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/5">
              {referred.map((r) => {
                const o = byId.get(r.referredUserId)
                return (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <Link href={`/admin/vip/members/${r.referredUserId}`} className="truncate hover:underline">{name(o)}</Link>
                    <span className="shrink-0 text-xs text-white/50">
                      {r.awardedAt ? `Paid ${(txPts.get(r.awardTxnId ?? '') ?? 0).toLocaleString('en-US')} pts` : o?.membership?.paymentConfirmedAt ? 'Member' : 'Signed up'}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          <Link href="/admin/vip/rewards/referrals" className="mt-3 inline-flex items-center gap-1 text-xs text-brand-300 hover:underline">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Every referral
          </Link>
        </section>

        <section className="glass rounded-2xl p-5" aria-labelledby="att-h">
          <h3 id="att-h" className="flex items-center gap-2 font-semibold">
            <CalendarCheck className="h-4 w-4 text-brand-300" aria-hidden="true" /> Live sessions
          </h3>
          {attendance.length === 0 ? (
            <p className="mt-3 text-sm text-white/40">Has not joined a live session yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/5">
              {attendance.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <Link href={`/admin/vip/events/${a.event.id}`} className="truncate hover:underline">{a.event.title}</Link>
                  <span className="shrink-0 text-xs text-white/50">
                    {formatDate(a.event.startsAt)} · {attended(a) ? 'attended' : 'absent'}
                    {a.status ? ' (team)' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="glass rounded-2xl p-5" aria-labelledby="mod-h">
          <h3 id="mod-h" className="flex items-center gap-2 font-semibold">
            <Mail className="h-4 w-4 text-brand-300" aria-hidden="true" /> Notices from the team
          </h3>
          {actions.length === 0 ? (
            <p className="mt-3 text-sm text-white/40">No moderation decisions about this member.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/5">
              {actions.map((a) => (
                <li key={a.id} className="py-2 text-sm">
                  <p className="font-medium">
                    {a.action.replace(/_/g, ' ').toLowerCase()} · <span className="text-white/50">{formatDate(a.createdAt)}</span>
                    {a.appealStatus && <span className="text-xs text-amber-300"> · appeal {a.appealStatus.toLowerCase()}</span>}
                  </p>
                  {a.reason && <p className="text-xs text-white/50">{a.reason}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
