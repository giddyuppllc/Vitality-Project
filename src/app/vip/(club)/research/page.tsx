import { requireVipPage } from '@/lib/vip/page-gate'
import { listTopics } from '@/lib/vip/knowledge/topics'
import { EmptyState, PageHeader } from '@/components/vip/ui'
import { ResearchDisclaimer } from '@/components/vip/peptides/research-disclaimer'
import { TopicTile } from '@/components/vip/knowledge/topic-card'
import { Chips, SearchBox, hrefWith } from '@/components/vip/knowledge/filters'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Research topics' }

export default async function ResearchTopicsPage({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string }> }) {
  const viewer = await requireVipPage('member')
  const sp = await searchParams
  const q = typeof sp.q === 'string' ? sp.q.trim().slice(0, 80) : ''
  const tag = typeof sp.tag === 'string' ? sp.tag.trim().toLowerCase().slice(0, 40) : ''
  const { topics, tags } = await listTopics(viewer, { q, tag })
  const chips = [{ key: '', label: 'All', href: hrefWith('/research', { q }), on: !tag }, ...tags.map((t) => ({ key: t, label: `#${t}`, href: hrefWith('/research', { q, tag: t }), on: t === tag }))]

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader art={art('hdr-library')} title="Research topics" intro="Plain-language explainers on what research is looking at, with the studies, products and videos behind each one." />
      <ResearchDisclaimer compact className="mb-5" />
      <SearchBox action="/research" q={q} hidden={{ tag }} label="Search research topics" placeholder="Search topics" />
      <Chips items={chips} label="Topic tags" />
      {topics.length === 0 ? (
        <EmptyState art={art('hdr-library')} title={q || tag ? 'Nothing matches that search' : 'No research topics yet'}>
          {q || tag ? 'Try another word or tag.' : 'New topics appear here as soon as the team publishes them.'}
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="topic-list">
          {topics.map((t) => (
            <li key={t.id}>
              <TopicTile topic={t} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
