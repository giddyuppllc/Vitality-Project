import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listSpaces } from '@/lib/vip/feed'
import { touchPresence } from '@/lib/vip/presence'
import { GLOBAL_LINKS, globalUrl } from '@/lib/vip/links'
import { VipShell } from '@/components/vip/shell'
import { welcomeOnVisit } from '@/lib/vip/mailer'
import { unreadConversationCount } from '@/lib/vip/messages'
import { getTeamLineSetting, teamLineOpen } from '@/lib/vip/levels'

export const dynamic = 'force-dynamic'

function navBadges(userId: string) {
  return Promise.all([
    prisma.vipNotification.count({ where: { userId, readAt: null } }),
    unreadConversationCount(userId),
    listSpaces(),
  ])
}

/**
 * Members-only shell. Every page below ALSO calls requireVipPage itself —
 * a layout alone is not an access check (it does not re-run on every client
 * navigation), so it only provides chrome here.
 */
export default async function ClubLayout({ children }: { children: React.ReactNode }) {
  // The nav badges only need the member's id, which the session cookie
  // carries: start them together with the access check instead of after it
  // (one database round trip less on every members' page). They are used only
  // once the check below has passed.
  const session = await getServerSession(authOptions)
  const sessionUserId = session?.user?.id ?? null
  const early = sessionUserId ? navBadges(sessionUserId) : null
  early?.catch(() => undefined) // a redirect below must not leave an unhandled rejection
  const viewer = await requireVipPage('member')
  // First visit by a member who was active before launch: the one-time
  // welcome email (no-op once sent — claimed with a conditional update).
  if (!viewer.welcomed && !viewer.isAdmin) {
    welcomeOnVisit(viewer.userId)
  }
  // Presence ("Active now" in the directory): one throttled write, never blocks the page.
  if (!viewer.suspended) void touchPresence(viewer.userId).catch(() => {})
  const [[unread, messages, spaces], teamLine] = await Promise.all([
    viewer.suspended ? Promise.resolve([0, 0, []] as const) : early && sessionUserId === viewer.userId ? early : navBadges(viewer.userId),
    getTeamLineSetting(),
  ])
  return (
    <VipShell
      viewer={{
        displayName: viewer.displayName,
        avatarUrl: viewer.avatarUrl,
        tier: viewer.tier,
        isAdmin: viewer.isAdmin,
        suspended: viewer.suspended,
        teamLine: teamLineOpen(teamLine, viewer.accessTier, viewer.isAdmin),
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
