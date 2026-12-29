import Link from 'next/link'
import { Lock, MessageSquareHeart } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { BODY_MAX, OPEN_THREADS_MAX, SUBJECT_MAX, listMemberThreads, teamLineAccess } from '@/lib/vip/team-line'
import { getTierLabels } from '@/lib/tier-benefits'
import { NewTeamThread } from '@/components/vip/team-line'
import { EmptyState, PageHeader, TierBadge, timeAgo } from '@/components/vip/ui'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Team line' }

/**
 * Team line — a private line to the Vitality team for members at the level
 * the team chose (/admin/vip/levels; Premium Stacks by default). Member gate,
 * so a member paused from the community can still reach the team.
 */
export default async function TeamLinePage() {
  const viewer = await requireVipPage('member')
  const [{ open, setting }, threads, names] = await Promise.all([teamLineAccess(viewer), listMemberThreads(viewer.userId), getTierLabels()])
  const openCount = threads.filter((t) => t.status === 'OPEN').length

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Team line"
        intro="A private line to the Vitality team: questions about your membership, your plan in the Clubhouse, or anything you would rather not post. Only you and the team see it."
      />
      {open ? (
        <div className="mb-6">
          {openCount < OPEN_THREADS_MAX ? (
            <NewTeamThread subjectMax={SUBJECT_MAX} bodyMax={BODY_MAX} />
          ) : (
            <p className="vip-surface p-5 text-sm text-white/65">You have {OPEN_THREADS_MAX} open conversations. Reply in one below, or wait for the team to close one.</p>
          )}
        </div>
      ) : (
        <div className="vip-surface mb-6 p-5 text-sm text-white/70" data-testid="team-line-locked">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-white">
            <Lock className="h-4 w-4 text-amber-200" aria-hidden="true" />
            {setting === 'OFF' ? 'The Team line is closed right now.' : <>The Team line opens at <TierBadge tier={setting} /></>}
          </p>
          <p className="mt-1">
            {setting === 'OFF'
              ? 'For anything about an order or your account, reply to any Clubhouse email or write to vital@vitalityproject.global.'
              : `It is part of ${names[setting]}${setting === 'PREMIUM' ? '' : ' and up'}. Your level and what each one includes are on your membership page.`}
          </p>
          {setting !== 'OFF' && (
            <Link href="/membership" className="vip-focus mt-3 inline-flex rounded font-semibold text-brand-300 hover:text-brand-200">See your membership</Link>
          )}
        </div>
      )}

      <section aria-labelledby="threads-h">
        <h2 id="threads-h" className="mb-3 text-base font-semibold">Your conversations</h2>
        {threads.length === 0 ? (
          <EmptyState title="No conversations yet.">{open ? 'Write to the team above and the reply lands here and in your notifications.' : 'Conversations with the team show here.'}</EmptyState>
        ) : (
          <ul className="vip-surface divide-y divide-white/[0.06]" data-testid="team-line-threads">
            {threads.map((t) => (
              <li key={t.id}>
                <Link href={`/team-line/${t.id}`} className="vip-focus flex items-start gap-3 p-4 hover:bg-white/[0.03]">
                  <MessageSquareHeart className={cn('mt-0.5 h-5 w-5 shrink-0', t.unread ? 'text-brand-300' : 'text-white/40')} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className={cn('truncate font-semibold', t.unread && 'text-white')}>{t.subject}</span>
                      <time dateTime={t.lastMessageAt} className="text-xs text-white/50">{timeAgo(t.lastMessageAt)}</time>
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-white/60">{t.preview}</span>
                    <span className="mt-1 block text-xs text-white/50">
                      {t.status === 'CLOSED' ? 'Closed' : t.lastFrom === 'TEAM' ? (t.unread ? 'New reply from the team' : 'The team replied') : 'With the team'}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
