import Link from 'next/link'
import { AtSign, CheckCircle2, Heart, MessageCircle, MessageSquare, Reply, Settings, ShieldAlert, UserPlus } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { VIP_COPY } from '@/lib/vip/copy'
import { requireVipPage } from '@/lib/vip/page-gate'
import { blockedIdSet } from '@/lib/vip/blocks'
import { Avatar, EmptyState, PageHeader, timeAgo } from '@/components/vip/ui'
import { MarkAllRead } from '@/components/vip/mark-all-read'
import { SystemNotification } from '@/components/vip/system-notification'
import { cn } from '@/lib/utils'
import { SOCIAL_COPY } from '@/lib/vip/social-copy'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notifications' }

const TEXT = {
  COMMENT: { icon: MessageCircle, verb: 'commented on your post' },
  REPLY: { icon: Reply, verb: 'replied to your comment' },
  MENTION: { icon: AtSign, verb: 'mentioned you' },
  FOLLOW: { icon: UserPlus, verb: 'started following you' },
  MESSAGE: { icon: MessageSquare, verb: 'sent you a message' },
  LIKE: { icon: Heart, verb: 'liked your post' },
} as const

/** Notices with no member behind them (lib/vip/notify.ts notifyAccount). */
const ACCOUNT = {
  MODERATION: { icon: ShieldAlert, text: 'You have a notice from the Clubhouse team.', href: '/notices' },
  REPORT_UPDATE: { icon: CheckCircle2, text: SOCIAL_COPY.safety.reportUpdate, href: '/notices' },
} as const

function hrefFor(n: { type: string; postId: string | null; actorId: string | null; conversationId: string | null }): string {
  if (n.type in ACCOUNT) return ACCOUNT[n.type as keyof typeof ACCOUNT].href
  if (n.type === 'FOLLOW' && n.actorId) return `/members/${n.actorId}`
  if (n.type === 'MESSAGE' && n.conversationId) return `/messages/${n.conversationId}`
  return n.postId ? `/posts/${n.postId}` : '/feed'
}

export default async function NotificationsPage() {
  const viewer = await requireVipPage('community')
  const hidden = await blockedIdSet(viewer.userId)
  const items = await prisma.vipNotification.findMany({
    where: {
      userId: viewer.userId,
      ...(hidden.size ? { OR: [{ actorId: null }, { actorId: { notIn: [...hidden] } }] } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  const actorIds = [...new Set(items.map((i) => i.actorId).filter(Boolean) as string[])]
  const actors = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true, username: true, vipProfile: { select: { displayName: true, avatarUrl: true } } },
      })
    ).map((u) => [
      u.id,
      { name: u.vipProfile?.displayName || u.name || u.username || 'A member', avatar: u.vipProfile?.avatarUrl ?? null },
    ]),
  )
  const unread = items.filter((i) => !i.readAt).length
  // "and N others" on batched likes: the live like count of that post/comment.
  const likeRows = items.filter((i) => i.type === 'LIKE')
  const likeCounts = new Map<string, number>()
  await Promise.all(
    likeRows.map(async (n) => {
      const where = n.commentId ? { commentId: n.commentId, kind: 'LIKE' } : { postId: n.postId, kind: 'LIKE' }
      likeCounts.set(n.id, await prisma.vipReaction.count({ where }))
    }),
  )

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Notifications">
        <span className="flex items-center gap-2">
          {unread > 0 && <MarkAllRead />}
          <Link href="/settings#notifications" aria-label="Notification settings" className="vip-focus grid h-9 w-9 place-items-center rounded-xl text-white/55 hover:bg-white/[0.06] hover:text-white">
            <Settings className="h-4 w-4" aria-hidden="true" />
          </Link>
        </span>
      </PageHeader>
      {items.length === 0 ? (
        <EmptyState title={VIP_COPY.empty.notifications.title}>{VIP_COPY.empty.notifications.body}</EmptyState>
      ) : (
        <ul className="vip-surface divide-y divide-white/[0.06]">
          {items.map((n) => {
            // System notifications (events, rewards, Academy, account…) carry their own text.
            if (n.title) {
              return (
                <li key={n.id}>
                  <SystemNotification
                    n={{ id: n.id, type: n.type, title: n.title, body: n.body, href: n.href, readAt: n.readAt?.toISOString() ?? null }}
                    ago={timeAgo(n.createdAt)}
                  />
                </li>
              )
            }
            const account = ACCOUNT[n.type as keyof typeof ACCOUNT]
            if (account) {
              return (
                <li key={n.id}>
                  <Link href={account.href} className={cn('vip-focus flex items-center gap-3 px-4 py-3.5 hover:bg-white/[0.03]', !n.readAt && 'bg-brand-500/[0.07]')}>
                    <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full bg-white/[0.06]">
                      <account.icon className="h-4 w-4 text-brand-200" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="text-white/85">{account.text}</p>
                      <p className="mt-0.5 text-xs text-white/45">{timeAgo(n.createdAt)}</p>
                    </div>
                    {!n.readAt && <span className="vip-pulse-dot shrink-0 text-brand-400" aria-label="unread" />}
                  </Link>
                </li>
              )
            }
            const kind = TEXT[n.type as keyof typeof TEXT] ?? TEXT.COMMENT
            const actor = n.actorId ? actors.get(n.actorId) : null
            const href = hrefFor(n)
            const others = n.type === 'LIKE' ? Math.max(0, (likeCounts.get(n.id) ?? 1) - 1) : 0
            const verb = n.type === 'LIKE'
              ? `${others > 0 ? `and ${others} other${others === 1 ? '' : 's'} ` : ''}liked your ${n.commentId ? 'comment' : 'post'}`
              : kind.verb
            return (
              <li key={n.id}>
                <Link href={href} className={cn('vip-focus flex items-center gap-3 px-4 py-3.5 hover:bg-white/[0.03]', !n.readAt && 'bg-brand-500/[0.07]')}>
                  <Avatar name={actor?.name ?? 'Member'} src={actor?.avatar} size={38} />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="text-white/85">
                      <span className="font-semibold text-white">{actor?.name ?? 'A member'}</span> {verb}
                    </p>
                    <p className="mt-0.5 text-xs text-white/45">{timeAgo(n.createdAt)}</p>
                  </div>
                  <kind.icon className="h-4 w-4 text-white/35" aria-hidden="true" />
                  {!n.readAt && <span className="vip-pulse-dot shrink-0 text-brand-400" aria-label="unread" />}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
