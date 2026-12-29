import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Lock, MessageSquareText } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { getSpaceCard, isSpaceModerator, spaceMembers } from '@/lib/vip/spaces'
import { SpaceJoinButton, SpaceRoster } from '@/components/vip/spaces'
import { PageHeader, TierBadge } from '@/components/vip/ui'
import { VIP_COPY } from '@/lib/vip/copy'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Space' }

/** One space: what it is, join / leave, its members and (moderators) requests to join. */
export default async function SpacePage({ params }: { params: Promise<{ slug: string }> }) {
  const viewer = await requireVipPage('community')
  const { slug } = await params
  const space = await getSpaceCard(viewer, decodeURIComponent(slug))
  if (!space) notFound()
  const mod = await isSpaceModerator(viewer, space.id)
  const isPrivate = space.visibility === 'PRIVATE'
  const canSee = !space.tierLocked && (!isPrivate || space.myStatus === 'ACTIVE' || viewer.isAdmin)
  const [members, pending] = await Promise.all([
    canSee ? spaceMembers(viewer, space.id) : Promise.resolve([]),
    mod ? spaceMembers(viewer, space.id, { pending: true }) : Promise.resolve([]),
  ])

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/spaces" className="vip-focus mb-3 inline-flex items-center gap-1.5 rounded text-sm text-white/55 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All spaces
      </Link>
      <PageHeader title={`# ${space.name}`} intro={space.description ?? undefined}>
        {!space.tierLocked && <SpaceJoinButton slug={space.slug} name={space.name} initial={space.myStatus} isPrivate={isPrivate} />}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-white/60">
        {isPrivate && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/25 bg-amber-200/[0.06] px-3 py-1 text-amber-100">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Private: only members see its posts
          </span>
        )}
        {space.minTier && space.minTier !== 'CLUB' && (
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> {VIP_COPY.spaces.levelOnly} <TierBadge tier={space.minTier} />
          </span>
        )}
        <span>{space.memberCount} member{space.memberCount === 1 ? '' : 's'}</span>
        {canSee && (
          <Link href={`/feed?space=${encodeURIComponent(space.slug)}`} className="vip-focus inline-flex items-center gap-1.5 rounded font-semibold text-brand-300 hover:text-brand-200">
            <MessageSquareText className="h-4 w-4" aria-hidden="true" /> Open the space’s posts
          </Link>
        )}
      </div>
      {canSee ? (
        <SpaceRoster slug={space.slug} rows={members} pending={pending} canModerate={mod} isTeam={viewer.isAdmin} viewerId={viewer.userId} />
      ) : (
        <div className="vip-surface p-5 text-sm text-white/65">
          {space.tierLocked ? (
            <>
              {VIP_COPY.spaces.tierLocked}{' '}
              <Link href="/membership" className="vip-focus rounded font-semibold text-brand-300 hover:text-brand-200">{VIP_COPY.spaces.seeLevels}</Link>
            </>
          ) : space.myStatus === 'PENDING'
            ? 'Your request is with the space’s moderators. You’ll get a notification when you’re in.'
            : 'Ask to join, and a moderator will let you in. Its posts and members show here once you’re in.'}
          {mod && pending.length > 0 && (
            <div className="mt-4">
              <SpaceRoster slug={space.slug} rows={[]} pending={pending} canModerate={mod} isTeam={viewer.isAdmin} viewerId={viewer.userId} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
