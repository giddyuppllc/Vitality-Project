import Link from 'next/link'
import { Clock, Flame, LayoutGrid, Lock, Search } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listFeed } from '@/lib/vip/feed'
import { isSpaceModerator, listSpaceCards } from '@/lib/vip/spaces'
import { SpaceJoinButton } from '@/components/vip/spaces'
import { PostCard } from '@/components/vip/post-card'
import { FeedList } from '@/components/vip/feed-list'
import { Composer } from '@/components/vip/composer'
import { EmptyState, PageHeader } from '@/components/vip/ui'
import { cn } from '@/lib/utils'
import { VIP_COPY } from '@/lib/vip/copy'
import { SOCIAL_COPY } from '@/lib/vip/social-copy'
import { onboardingSteps } from '@/lib/vip/onboarding'
import { suggestedMembers } from '@/lib/vip/social'
import { OnboardingCard } from '@/components/vip/onboarding-card'
import { FeedTabs, SuggestedMembers } from '@/components/vip/social'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Community' }

export default async function FeedPage({
  searchParams,
}: {
  searchParams: Promise<{ space?: string; q?: string; tab?: string; sort?: string }>
}) {
  const viewer = await requireVipPage('community')
  const { space, q, tab, sort: sortParam } = await searchParams
  const following = tab === 'following' && !q
  // "Top this week" ranks the Everyone feed (and a space) by reactions.
  const top = sortParam === 'top' && !q && !following
  const [spaces, feed, steps, suggestions] = await Promise.all([
    listSpaceCards(viewer),
    listFeed({ viewer, space: following ? null : space, q, following, sort: top ? 'top' : 'new' }),
    viewer.onboarded ? Promise.resolve(null) : onboardingSteps(viewer.userId),
    following ? suggestedMembers(viewer, 5) : Promise.resolve([]),
  ])
  const current = following ? null : (spaces.find((s) => s.slug === space) ?? null)
  // A private space the viewer is not in: they see what it is and can ask to join.
  const tierLocked = !!current && current.tierLocked
  const locked = tierLocked || (!!current && current.visibility === 'PRIVATE' && current.myStatus !== 'ACTIVE' && !viewer.isAdmin)
  const moderatesHere = current ? await isSpaceModerator(viewer, current.id) : false
  const postable = spaces.filter((s) => !s.tierLocked && (viewer.isAdmin || !s.adminOnly) && (s.visibility === 'OPEN' || s.myStatus === 'ACTIVE' || viewer.isAdmin))
  const showOnboarding = !!steps && !q && !space && !following && steps.some((s) => !s.done)
  const empty = q ? VIP_COPY.empty.search : current ? VIP_COPY.empty.space : VIP_COPY.empty.feed

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={q ? 'Search' : current ? `# ${current.name}` : VIP_COPY.feed.title}
        intro={q || current ? undefined : VIP_COPY.feed.subtitle}
      />

      {!q && <FeedTabs current={following ? 'following' : 'everyone'} />}

      {showOnboarding && <OnboardingCard steps={steps!} />}

      <form action="/search" method="get" role="search" className="mb-4 md:hidden">
        <label className="relative block">
          <span className="sr-only">Search the community</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden="true" />
          <input
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Search posts"
            className="vip-focus h-11 w-full rounded-xl border border-white/10 bg-white/[0.05] pl-9 pr-3 text-sm text-white placeholder:text-white/40"
          />
        </label>
      </form>

      {spaces.length > 0 && !q && !following && (
        <nav className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden" aria-label="Spaces">
          {[{ slug: '', name: 'All', visibility: 'OPEN' as const }, ...spaces].map((s) => {
            const on = (s.slug || null) === (space || null)
            return (
              <Link
                key={s.slug || 'all'}
                href={s.slug ? `/feed?space=${encodeURIComponent(s.slug)}` : '/feed'}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'vip-focus shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium',
                  on ? 'border-white/25 bg-white/[0.1] text-white' : 'border-white/10 text-white/60 hover:text-white',
                )}
              >
                {s.slug ? `# ${s.name}` : s.name}
                {s.visibility === 'PRIVATE' && <Lock className="ml-1 inline h-3 w-3 text-amber-200" aria-label="private" />}
              </Link>
            )
          })}
          <Link href="/spaces" className="vip-focus inline-flex shrink-0 items-center gap-1.5 rounded-full border border-dashed border-white/15 px-3.5 py-1.5 text-sm font-medium text-white/60 hover:text-white">
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" /> All spaces
          </Link>
        </nav>
      )}

      {current && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          {current.description && <p className="min-w-0 flex-1 text-sm text-white/55">{current.description}</p>}
          <Link href={`/spaces/${current.slug}`} className="vip-focus text-sm text-white/55 hover:text-white">
            {current.memberCount} member{current.memberCount === 1 ? '' : 's'}
          </Link>
          {!current.tierLocked && <SpaceJoinButton slug={current.slug} name={current.name} initial={current.myStatus} isPrivate={current.visibility === 'PRIVATE'} size="sm" />}
        </div>
      )}

      {!q && !following && (
        <nav aria-label="Sort posts" className="mb-4 inline-flex gap-1 rounded-xl border border-white/[0.08] bg-white/[0.03] p-1 text-sm">
          {[
            { key: 'new', label: 'Newest', icon: Clock },
            { key: 'top', label: 'Top this week', icon: Flame },
          ].map((o) => {
            const on = (o.key === 'top') === top
            const qs = new URLSearchParams({ ...(space ? { space } : {}), ...(o.key === 'top' ? { sort: 'top' } : {}) }).toString()
            return (
              <Link
                key={o.key}
                href={qs ? `/feed?${qs}` : '/feed'}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'vip-focus inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium',
                  on ? 'bg-brand-500/20 text-white ring-1 ring-inset ring-brand-400/30' : 'text-white/60 hover:text-white',
                )}
              >
                <o.icon className={cn('h-4 w-4', on && o.key === 'top' && 'vip-flame text-amber-300')} aria-hidden="true" />
                {o.label}
              </Link>
            )
          })}
        </nav>
      )}

      {q ? (
        <p className="mb-4 text-sm text-white/60">
          Results for <span className="font-semibold text-white">“{q}”</span> ·{' '}
          <Link href="/feed" className="text-brand-300 hover:text-brand-200">clear</Link>
        </p>
      ) : (
        !following && !top && !locked && (
          <div className="mb-4">
            <Composer
              viewerName={viewer.displayName}
              viewerAvatar={viewer.avatarUrl}
              spaces={postable.map((s) => ({ id: s.id, name: s.name, adminOnly: s.adminOnly }))}
              defaultSpaceId={current && postable.some((p) => p.id === current.id) ? current.id : null}
              isAdmin={viewer.isAdmin}
            />
          </div>
        )
      )}

      {feed.pinned.length > 0 && (
        <section aria-label="Pinned" className="mb-3 space-y-3">
          {feed.pinned.map((p) => (
            <PostCard key={p.id} post={p} viewerId={viewer.userId} canModerate={viewer.isAdmin} />
          ))}
        </section>
      )}

      {tierLocked ? (
        <div className="vip-surface p-5 text-sm text-white/65">
          <p className="flex items-center gap-2 font-semibold text-white">
            <Lock className="h-4 w-4 text-amber-200" aria-hidden="true" /> {VIP_COPY.spaces.tierLockedTitle}
          </p>
          <p className="mt-1">
            {VIP_COPY.spaces.tierLocked}{' '}
            <Link href="/membership" className="vip-focus rounded font-semibold text-brand-300 hover:text-brand-200">{VIP_COPY.spaces.seeLevels}</Link>
          </p>
        </div>
      ) : locked ? (
        <div className="vip-surface p-5 text-sm text-white/65">
          <p className="flex items-center gap-2 font-semibold text-white">
            <Lock className="h-4 w-4 text-amber-200" aria-hidden="true" /> This space is private
          </p>
          <p className="mt-1">
            {current?.myStatus === 'PENDING' ? 'Your request is with its moderators. You’ll get a notification when you’re in.' : 'Ask to join and a moderator will let you in.'}
          </p>
        </div>
      ) : following && feed.posts.length === 0 ? (
        <div className="space-y-4">
          <EmptyState title={SOCIAL_COPY.following.emptyTitle}>{SOCIAL_COPY.following.emptyBody}</EmptyState>
          <SuggestedMembers members={suggestions} />
        </div>
      ) : feed.posts.length === 0 && feed.pinned.length === 0 ? (
        top ? (
          <EmptyState title="Nothing has taken off this week">Posts with the most reactions in the last 7 days show here. Switch to Newest to see everything.</EmptyState>
        ) : (
          <EmptyState title={empty.title}>{empty.body}</EmptyState>
        )
      ) : (
        <>
          {following && suggestions.length > 0 && feed.posts.length < 5 && (
            <div className="mb-3">
              <SuggestedMembers members={suggestions} />
            </div>
          )}
          <FeedList
            key={`${space ?? ''}|${q ?? ''}|${following ? 'f' : ''}|${top ? 't' : ''}|${feed.posts[0]?.id ?? ''}|${feed.posts.length}`}
            initial={feed.posts}
            initialCursor={feed.nextCursor}
            query={{ space: following ? undefined : space, q, tab: following ? 'following' : undefined, sort: top ? 'top' : undefined }}
            viewerId={viewer.userId}
            canModerate={viewer.isAdmin}
            canHideInSpace={moderatesHere && !viewer.isAdmin}
          />
        </>
      )}
    </div>
  )
}
