import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Lock } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { getTopicPage } from '@/lib/vip/knowledge/topics'
import { renderLessonMarkdown } from '@/lib/vip/text'
import { TierBadge } from '@/components/vip/ui'
import { ResearchDisclaimer } from '@/components/vip/peptides/research-disclaimer'
import { VideoEmbeds } from '@/components/vip/knowledge/video-grid'
import { RESEARCH_LIBRARY_HREF, storeImage } from '@/lib/vip/peptides'
import { GLOBAL_LINKS } from '@/lib/vip/links'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const t = /^[a-z0-9-]{1,80}$/.test(slug) ? await prisma.knowledgeTopic.findFirst({ where: { slug, published: true }, select: { title: true } }) : null
  return { title: t?.title ?? 'Research topics' }
}

export default async function ResearchTopicPage({ params }: { params: Promise<{ slug: string }> }) {
  const viewer = await requireVipPage('member')
  const data = await getTopicPage((await params).slug, viewer)
  if (!data) notFound()
  const { topic, body, products, videos } = data

  return (
    <article className="mx-auto max-w-3xl">
      <Link href="/research" className="vip-focus mb-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-white/60 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Research topics
      </Link>
      {topic.coverImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={topic.coverImage} alt="" className="mb-5 aspect-[16/7] w-full rounded-2xl border border-white/10 object-cover" />
      )}
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{topic.title}</h1>
      {topic.summary && <p className="mt-3 text-lg leading-relaxed text-white/80">{topic.summary}</p>}
      {topic.tags.length > 0 && (
        <p className="mt-3 flex flex-wrap gap-1.5">
          {topic.tags.map((t) => (
            <Link key={t} href={`/research?tag=${encodeURIComponent(t)}`} className="vip-focus rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-white/65 hover:text-white">
              #{t}
            </Link>
          ))}
        </p>
      )}
      <ResearchDisclaimer className="my-6" />

      {body === null ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 p-4 text-sm text-white/75" data-testid="topic-locked">
          <Lock className="h-4 w-4" aria-hidden="true" />
          <span>This topic opens at</span> <TierBadge tier={topic.minTier} />
          <a href={GLOBAL_LINKS.manageMembership()} className="font-semibold text-brand-300 hover:text-brand-200">
            Change level at vitalityproject.global →
          </a>
        </div>
      ) : (
        <>
          {body.trim() && <div className="vip-prose mb-8" dangerouslySetInnerHTML={{ __html: renderLessonMarkdown(body) }} />}
          <VideoEmbeds videos={videos} />
          {products.length > 0 && (
            <section className="mb-8" aria-label="In the library">
              <h2 className="mb-3 text-lg font-bold">In the library</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {products.map((p) => (
                  <li key={p.id}>
                    <Link href={`${RESEARCH_LIBRARY_HREF}/${p.slug}`} className="vip-surface vip-focus flex items-center gap-3 p-3 hover:bg-white/[0.06]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={storeImage(p.image)} alt="" className="h-12 w-12 rounded-lg bg-black/30 object-contain" loading="lazy" />
                      <span className="font-semibold">{p.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <p className="text-xs text-white/45">Last updated {topic.updatedAt.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Phoenix' })}</p>
    </article>
  )
}
