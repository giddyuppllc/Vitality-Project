import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireVipPage } from '@/lib/vip/page-gate'
import { BODY_MAX, getMemberThread, teamLineAccess } from '@/lib/vip/team-line'
import { TeamThreadReply } from '@/components/vip/team-line'
import { Avatar, timeAgo } from '@/components/vip/ui'
import { Monogram } from '@/components/vip/monogram'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Team line' }

/** One Team line conversation — the member's own only (anyone else's is a 404). */
export default async function TeamThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireVipPage('member')
  const { id } = await params
  const [thread, { open }] = await Promise.all([getMemberThread(viewer.userId, id, { markRead: true }), teamLineAccess(viewer)])
  if (!thread) notFound()
  // Opening the conversation reads its notifications too.
  await prisma.vipNotification.updateMany({ where: { userId: viewer.userId, type: 'teamline.reply', href: `/team-line/${id}`, readAt: null }, data: { readAt: new Date() } })

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/team-line" className="vip-focus mb-3 inline-flex items-center gap-1.5 rounded text-sm text-white/55 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Team line
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">{thread.subject}</h1>
      <p className="mt-1 text-sm text-white/55">{thread.status === 'CLOSED' ? 'Closed by the team — reply to open it again.' : 'Only you and the Vitality team see this conversation.'}</p>

      <ol className="mt-5 space-y-3" data-testid="team-line-messages">
        {thread.messages.map((m) => (
          <li key={m.id} className={cn('flex gap-3', !m.fromTeam && 'flex-row-reverse')}>
            {m.fromTeam ? (
              <span className="grid h-9 w-9 shrink-0 place-items-center" aria-hidden="true"><Monogram size={36} /></span>
            ) : (
              <Avatar name={viewer.displayName} src={viewer.avatarUrl} size={36} />
            )}
            <div className={cn('max-w-[85%] rounded-2xl px-4 py-3 text-sm', m.fromTeam ? 'vip-surface' : 'bg-brand-500/20 ring-1 ring-inset ring-brand-400/25')}>
              <p className="text-xs font-semibold text-white/60">
                {m.fromTeam ? 'The Vitality team' : 'You'} · <time dateTime={m.createdAt}>{timeAgo(m.createdAt)}</time>
              </p>
              <p className="mt-1 whitespace-pre-line text-white/85">{m.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-6">
        {open ? (
          <TeamThreadReply endpoint={`/api/vip/team-line/${thread.id}`} bodyMax={BODY_MAX} />
        ) : (
          <p className="vip-surface p-4 text-sm text-white/65">Replying needs the Team line level. Your membership page shows which level includes it.</p>
        )}
      </div>
    </div>
  )
}
