import { prisma } from '@/lib/prisma'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listSpaces } from '@/lib/vip/feed'
import { touchPresence } from '@/lib/vip/presence'
import { GLOBAL_LINKS, globalUrl } from '@/lib/vip/links'
import { VipShell } from '@/components/vip/shell'
import { sendClubhouseWelcome } from '@/lib/vip/mailer'
import { unreadConversationCount } from '@/lib/vip/messages'

export const dynamic = 'force-dynamic'

/**
 * Members-only shell. Every page below ALSO calls requireVipPage itself —
 * a layout alone is not an access check (it does not re-run on every client
 * navigation), so it only provides chrome here.
 */
export default async function ClubLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireVipPage('member')
  // First visit by a member who was active before launch: the one-time
  // welcome email (no-op once sent — claimed with a conditional update).
  if (!viewer.welcomed && !viewer.isAdmin) {
    void sendClubhouseWelcome(viewer.userId).catch(() => {})
  }
  // Presence ("Active now" in the directory): one throttled write, never blocks the page.
  if (!viewer.suspended) void touchPresence(viewer.userId).catch(() => {})
  const [unread, messages, spaces] = await Promise.all([
    viewer.suspended
      ? Promise.resolve(0)
      : prisma.vipNotification.count({ where: { userId: viewer.userId, readAt: null } }),
    viewer.suspended ? Promise.resolve(0) : unreadConversationCount(viewer.userId),
    viewer.suspended ? Promise.resolve([]) : listSpaces(),
  ])
  return (
    <VipShell
      viewer={{
        displayName: viewer.displayName,
        avatarUrl: viewer.avatarUrl,
        tier: viewer.tier,
        isAdmin: viewer.isAdmin,
        suspended: viewer.suspended,
      }}
      // One counter per nav badge (lib/vip/nav.ts). The shell keeps the
      // messages count live (polls /api/vip/messages/unread).
      badges={{ notifications: unread, messages }}
      spaces={spaces.map((s) => ({ slug: s.slug, name: s.name }))}
      shopUrl={GLOBAL_LINKS.shop()}
      adminUrl={viewer.isAdmin ? globalUrl('/admin/vip') : null}
    >
      {children}
    </VipShell>
  )
}
