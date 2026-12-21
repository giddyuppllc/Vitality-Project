import Link from 'next/link'
import { Clock, Flame, Search } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listFeed, listSpaces } from '@/lib/vip/feed'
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
    listSpaces(),
    listFeed({ viewer, space: following ? null : space, q, following, sort: top ? 'top' : 'new' }),
    viewer.onboarded ? Promise.resolve(null) : onboardingSteps(viewer.userId),
    following ? suggestedMembers(viewer, 5) : Promise.resolve([]),
  ])
  const current = following ? null : (spaces.find((s) => s.slug === space) ?? null)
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
          {[{ slug: '', name: 'All' }, ...spaces].map((s) => {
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
              </Link>
            )
          })}
        </nav>
      )}

      {current?.description && <p className="mb-4 text-sm text-white/55">{current.description}</p>}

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
        !following && !top && (
          <div className="mb-4">
            <Composer
              viewerName={viewer.displayName}
              viewerAvatar={viewer.avatarUrl}
              spaces={spaces.map((s) => ({ id: s.id, name: s.name, adminOnly: s.adminOnly }))}
              defaultSpaceId={current && (!current.adminOnly || viewer.isAdmin) ? current.id : null}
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

      {following && feed.posts.length === 0 ? (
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
          />
        </>
      )}
    </div>
  )
}
