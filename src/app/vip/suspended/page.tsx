import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getVipViewer } from '@/lib/vip/access'
import { Wordmark } from '@/components/vip/ui'
import { VIP_COPY } from '@/lib/vip/copy'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Community access paused' }

export default async function SuspendedPage() {
  const viewer = await getVipViewer()
  if (!viewer) redirect('/signin')
  if (!viewer.suspended) redirect('/dashboard')
  // The decision behind it (what the member was told), if the team recorded one.
  const notice = await prisma.vipModerationAction.findFirst({
    where: { userId: viewer.userId, action: { in: ['SUSPEND', 'BAN'] } },
    orderBy: { createdAt: 'desc' },
    select: { reason: true, action: true },
  })
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <Wordmark />
      <div className="vip-surface-strong mt-8 p-6">
        <h1 className="text-xl font-bold">{VIP_COPY.suspended.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/65">{VIP_COPY.suspended.body}</p>
        {notice?.reason && (
          <blockquote className="mt-3 whitespace-pre-line rounded-xl bg-white/[0.05] p-3 text-sm text-white/80">{notice.reason}</blockquote>
        )}
        {viewer.suspendedUntil && (
          <p className="mt-2 text-sm text-white/70">
            Your community access returns on{' '}
            {viewer.suspendedUntil.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York' })} ET.
          </p>
        )}
        <p className="mt-2 text-sm text-white/50">{VIP_COPY.suspended.contact}</p>
        <Link href="/notices" className="mt-3 inline-block text-sm font-semibold text-brand-300 hover:text-brand-200">
          See the notice{notice ? ' and appeal' : ''} →
        </Link>
        <div className="mt-5 flex flex-wrap gap-2 text-sm font-semibold">
          <Link href="/classroom" className="vip-focus rounded-xl border border-white/15 px-4 py-2 hover:bg-white/[0.06]">Classroom</Link>
          <Link href="/events" className="vip-focus rounded-xl border border-white/15 px-4 py-2 hover:bg-white/[0.06]">Events</Link>
          <Link href="/rewards" className="vip-focus rounded-xl border border-white/15 px-4 py-2 hover:bg-white/[0.06]">Rewards</Link>
        </div>
      </div>
    </div>
  )
}
