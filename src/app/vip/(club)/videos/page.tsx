import { requireVipPage } from '@/lib/vip/page-gate'
import { listVideos } from '@/lib/vip/knowledge/videos'
import { EmptyState, PageHeader } from '@/components/vip/ui'
import { VideoTile } from '@/components/vip/knowledge/video-grid'
import { Chips, SearchBox, hrefWith } from '@/components/vip/knowledge/filters'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Videos' }

export default async function VideoLibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; c?: string; tag?: string }> }) {
  const viewer = await requireVipPage('member')
  const sp = await searchParams
  const q = typeof sp.q === 'string' ? sp.q.trim().slice(0, 80) : ''
  const c = typeof sp.c === 'string' ? sp.c.slice(0, 80) : ''
  const tag = typeof sp.tag === 'string' ? sp.tag.trim().toLowerCase().slice(0, 40) : ''
  const { videos, categories, tags } = await listVideos(viewer, { q, category: c, tag })
  const catChips = [
    { key: '', label: 'All', href: hrefWith('/videos', { q, tag }), on: !c },
    ...categories.map((x) => ({ key: x, label: x, href: hrefWith('/videos', { q, c: x, tag }), on: x === c })),
  ]
  const tagChips = [
    { key: '', label: 'Any tag', href: hrefWith('/videos', { q, c }), on: !tag },
    ...tags.map((t) => ({ key: t, label: `#${t}`, href: hrefWith('/videos', { q, c, tag: t }), on: t === tag })),
  ]

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader art={art('hdr-events')} title="Videos" intro="Explainers, training sessions and research walk-throughs from the team — watch here, any time." />
      <SearchBox action="/videos" q={q} hidden={{ c, tag }} label="Search videos" placeholder="Search videos" />
      <Chips items={catChips} label="Video categories" />
      <Chips items={tagChips} label="Video tags" />
      {videos.length === 0 ? (
        <EmptyState art={art('hdr-events')} title={q || c || tag ? 'Nothing matches that search' : 'No videos yet'}>
          {q || c || tag ? 'Try another word, category or tag.' : 'New videos appear here as soon as the team publishes them.'}
        </EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="video-list">
          {videos.map((v) => (
            <li key={v.id}>
              <VideoTile video={v} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
