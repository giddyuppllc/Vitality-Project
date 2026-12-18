'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Award, Bell, BookOpen, CalendarDays, Dumbbell, Gift, Library, ShieldCheck, Sparkles, UserPlus, Users } from 'lucide-react'
import { cn } from '@/lib/utils'

const ICONS = {
  membership: Sparkles,
  event: CalendarDays,
  points: Gift,
  reward: Gift,
  badge: Award,
  referral: UserPlus,
  academy: BookOpen,
  fitness: Dumbbell,
  library: Library,
  digest: Bell,
  security: ShieldCheck,
  admin: Users,
} as const

/**
 * One system notification (lib/vip/notification-center.ts) in the
 * notifications list. Opening it marks it read; links to clubhouse APIs (the
 * session Join button) or to .global open as plain links.
 */
export function SystemNotification({
  n,
  ago,
}: {
  n: { id: string; type: string; title: string; body: string | null; href: string | null; readAt: string | null }
  ago: string
}) {
  const router = useRouter()
  const Icon = ICONS[n.type.split('.')[0] as keyof typeof ICONS] ?? Bell
  const href = n.href || '/notifications'
  const plain = href.startsWith('/api/') || /^https?:\/\//i.test(href)
  const markRead = () => {
    if (n.readAt) return
    void fetch('/api/vip/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [n.id] }),
      keepalive: true,
    })
      .then(() => router.refresh())
      .catch(() => {})
  }
  const inner = (
    <>
      <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.05]" aria-hidden="true">
        <Icon className="h-4 w-4 text-brand-300" />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-white">{n.title}</p>
        {n.body && <p className="mt-0.5 text-white/70">{n.body}</p>}
        <p className="mt-0.5 text-xs text-white/45">{ago}</p>
      </div>
      {!n.readAt && <span className="h-2 w-2 rounded-full bg-brand-400" aria-label="unread" />}
    </>
  )
  const cls = cn('vip-focus flex items-center gap-3 px-4 py-3.5 hover:bg-white/[0.03]', !n.readAt && 'bg-brand-500/[0.07]')
  return plain ? (
    <a href={href} onClick={markRead} className={cls} {...(/^https?:\/\//i.test(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {inner}
    </a>
  ) : (
    <Link href={href} onClick={markRead} className={cls}>
      {inner}
    </Link>
  )
}
