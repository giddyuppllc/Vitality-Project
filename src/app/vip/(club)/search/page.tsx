import Link from 'next/link'
import { Hash, MessageSquareText, Search, Users } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listFeed } from '@/lib/vip/feed'
import { listMembers } from '@/lib/vip/members'
import { blockedIdSet } from '@/lib/vip/blocks'
import { searchHashtags } from '@/lib/vip/hashtags'
import { FeedList } from '@/components/vip/feed-list'
import { MemberRow, TagList } from '@/components/vip/social'
import { EmptyState, PageHeader } from '@/components/vip/ui'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Search' }

const PEOPLE_PREVIEW = 6

/**
 * One search across the community: members (name, @username, interests),
 * #hashtags and posts. Every list applies the usual rules — blocks either
 * way, mutes, paused and suspended members, hidden posts.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const viewer = await requireVipPage('community')
  const q = ((await searchParams).q ?? '').trim().slice(0, 100)
  const [people, tags, feed] = q
    ? await Promise.all([
        blockedIdSet(viewer.userId).then((ex) => listMembers(q, { excludeIds: ex, take: PEOPLE_PREVIEW + 1 })),
        searchHashtags(q, 12),
        listFeed({ viewer, q }),
      ])
    : [[], [], { pinned: [], posts: [], nextCursor: null }]
  const nothing = q && people.length === 0 && tags.length === 0 && feed.posts.length === 0

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Search" intro={q ? undefined : 'Find members, #topics and posts across the Clubhouse.'} />
      <form action="/search" method="get" role="search" className="mb-6">
        <label className="relative block">
          <span className="sr-only">Search the Clubhouse</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden="true" />
          <input
            name="q"
            type="search"
            defaultValue={q}
            autoFocus={!q}
            placeholder="Search members, #topics and posts"
            className="vip-focus h-11 w-full rounded-xl border border-white/10 bg-white/[0.05] pl-9 pr-3 text-sm text-white placeholder:text-white/40"
          />
        </label>
      </form>

      {!q ? (
        <EmptyState title="What are you looking for?">Try a member’s name, an @username, an interest like #sleep, or a word from a post.</EmptyState>
      ) : nothing ? (
        <EmptyState title={`Nothing matches “${q}”`}>Check the spelling, or try a shorter word.</EmptyState>
      ) : (
        <div className="space-y-6">
          {people.length > 0 && (
            <section className="vip-surface vip-rise-soft" aria-labelledby="s-people">
              <h2 id="s-people" className="flex items-center gap-2 px-4 pb-1 pt-4 text-sm font-semibold text-white/85">
                <Users className="h-4 w-4 text-brand-300" aria-hidden="true" /> Members
              </h2>
              <ul className="divide-y divide-white/[0.06]">
                {people.slice(0, PEOPLE_PREVIEW).map((m) => (
                  <MemberRow key={m.id} m={m} showFollow={m.id !== viewer.userId} />
                ))}
              </ul>
              {people.length > PEOPLE_PREVIEW && (
                <Link href={`/members?q=${encodeURIComponent(q)}`} className="vip-focus block border-t border-white/[0.06] px-4 py-3 text-sm font-medium text-brand-300 hover:text-brand-200">
                  See every matching member
                </Link>
              )}
            </section>
          )}
          {tags.length > 0 && (
            <section className="vip-rise-soft" aria-labelledby="s-tags">
              <h2 id="s-tags" className="mb-2 flex items-center gap-2 text-sm font-semibold text-white/85">
                <Hash className="h-4 w-4 text-brand-300" aria-hidden="true" /> Topics
              </h2>
              <TagList tags={tags} label="Matching topics" />
            </section>
          )}
          {feed.posts.length > 0 && (
            <section aria-labelledby="s-posts">
              <h2 id="s-posts" className="mb-2 flex items-center gap-2 text-sm font-semibold text-white/85">
                <MessageSquareText className="h-4 w-4 text-brand-300" aria-hidden="true" /> Posts
              </h2>
              <FeedList key={q} initial={feed.posts} initialCursor={feed.nextCursor} query={{ q }} viewerId={viewer.userId} canModerate={viewer.isAdmin} />
            </section>
          )}
        </div>
      )}
    </div>
  )
}
