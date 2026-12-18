import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listNotices } from '@/lib/vip/moderation'
import { SOCIAL_COPY } from '@/lib/vip/social-copy'
import { EmptyState, PageHeader, timeAgo } from '@/components/vip/ui'
import { AppealForm } from '@/components/vip/safety'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notices' }

const S = SOCIAL_COPY.safety

const TITLE: Record<string, string> = {
  WARN: 'A note from the team',
  REMOVE_POST: 'Your post was removed',
  REMOVE_COMMENT: 'Your comment was removed',
  SUSPEND: 'Community access paused',
  BAN: 'Community access ended',
  LIFT: 'Community access restored',
  UNBAN: 'Community access restored',
}

const APPEAL_STATUS: Record<string, string> = {
  OPEN: 'Appeal sent — the team is reviewing it.',
  UPHELD: 'Appeal reviewed — the decision stands.',
  REVERSED: 'Appeal accepted — the decision was reversed.',
}

/**
 * The member's moderation notices and appeals. Member gate (not community):
 * a suspended member must be able to read why and appeal.
 */
export default async function NoticesPage() {
  const viewer = await requireVipPage('member')
  const notices = await listNotices(viewer.userId)
  // Opening the page reads the notices.
  await prisma.vipNotification.updateMany({
    where: { userId: viewer.userId, type: { in: ['MODERATION', 'REPORT_UPDATE'] }, readAt: null },
    data: { readAt: new Date() },
  })

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={S.noticesTitle} intro={S.noticesIntro} />
      {notices.length === 0 ? (
        <EmptyState title={S.noticesEmpty} />
      ) : (
        <ul className="space-y-3">
          {notices.map((n) => (
            <li key={n.id} className="vip-surface p-5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold">{TITLE[n.action] ?? 'Notice from the team'}</h2>
                <time dateTime={n.createdAt} className="text-xs text-white/45">{timeAgo(n.createdAt)}</time>
              </div>
              {n.reason && <p className="mt-2 whitespace-pre-line text-white/80">{n.reason}</p>}
              {n.excerpt && (
                <blockquote className="mt-3 whitespace-pre-line rounded-xl bg-white/[0.04] p-3 text-white/65">{n.excerpt}</blockquote>
              )}
              {n.expiresAt && (
                <p className="mt-2 text-white/60">
                  Ends {new Date(n.expiresAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              )}
              {n.appealStatus && (
                <div className="mt-3 rounded-xl border border-white/10 p-3">
                  <p className="font-medium text-white/85">{APPEAL_STATUS[n.appealStatus] ?? n.appealStatus}</p>
                  {n.appealText && <p className="mt-1 whitespace-pre-line text-white/55">You wrote: {n.appealText}</p>}
                  {n.appealResponse && <p className="mt-1 whitespace-pre-line text-white/75">The team: {n.appealResponse}</p>}
                </div>
              )}
              {n.appealable && <AppealForm actionId={n.id} />}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-sm text-white/55">
        The <Link href="/guidelines" className="text-brand-300 hover:text-brand-200">Clubhouse Guidelines</Link> explain what the community is for.
      </p>
    </div>
  )
}
