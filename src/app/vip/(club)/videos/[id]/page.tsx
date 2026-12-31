import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { getVideo } from '@/lib/vip/knowledge/videos'
import { formatDuration } from '@/lib/vip/knowledge/shared'
import { targetsOf } from '@/lib/vip/knowledge/links'
import { VideoPlayer } from '@/components/vip/knowledge/video-player'
import { ResearchDisclaimer } from '@/components/vip/peptides/research-disclaimer'
import { prisma } from '@/lib/prisma'
import { RESEARCH_LIBRARY_HREF } from '@/lib/vip/peptides'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const v = /^[a-z0-9]{10,40}$/i.test(id) ? await prisma.knowledgeVideo.findFirst({ where: { id, published: true }, select: { title: true } }) : null
  return { title: v?.title ?? 'Videos' }
}

export default async function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireVipPage('member')
  const video = await getVideo((await params).id, viewer)
  if (!video) notFound()
  const [topicIds, productIds] = video.allowed
    ? await Promise.all([targetsOf('VIDEO', video.id, 'TOPIC'), targetsOf('VIDEO', video.id, 'PRODUCT')])
    : [[], []]
  const [topics, products] = await Promise.all([
    topicIds.length ? prisma.knowledgeTopic.findMany({ where: { id: { in: topicIds }, published: true }, select: { id: true, slug: true, title: true } }) : [],
    productIds.length ? prisma.product.findMany({ where: { id: { in: productIds }, status: 'ACTIVE' }, select: { id: true, slug: true, name: true } }) : [],
  ])
  const dur = formatDuration(video.durationSeconds)

  return (
    <article className="mx-auto max-w-4xl">
      <Link href="/videos" className="vip-focus mb-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-white/60 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Videos
      </Link>
      <VideoPlayer video={video} className="mb-5" />
      <p className="text-xs font-semibold uppercase tracking-wider text-white/60">
        {[video.category, dur].filter(Boolean).join(' · ')}
      </p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{video.title}</h1>
      {video.description && (
        <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-white/80">
          {video.description.split(/\n{2,}/).map((p, i) => (
            <p key={i} className="whitespace-pre-line">{p}</p>
          ))}
        </div>
      )}
      {video.tags.length > 0 && (
        <p className="mt-4 flex flex-wrap gap-1.5">
          {video.tags.map((t) => (
            <Link key={t} href={`/videos?tag=${encodeURIComponent(t)}`} className="vip-focus rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-white/65 hover:text-white">
              #{t}
            </Link>
          ))}
        </p>
      )}
      {(topics.length > 0 || products.length > 0) && (
        <section className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="Related">
          {topics.length > 0 && (
            <div>
              <h2 className="mb-2 text-sm font-semibold">Research topics</h2>
              <ul className="space-y-1.5 text-sm">
                {topics.map((t) => (
                  <li key={t.id}><Link href={`/research/${t.slug}`} className="vip-focus text-brand-200 hover:text-white">{t.title}</Link></li>
                ))}
              </ul>
            </div>
          )}
          {products.length > 0 && (
            <div>
              <h2 className="mb-2 text-sm font-semibold">In the library</h2>
              <ul className="space-y-1.5 text-sm">
                {products.map((p) => (
                  <li key={p.id}><Link href={`${RESEARCH_LIBRARY_HREF}/${p.slug}`} className="vip-focus text-brand-200 hover:text-white">{p.name}</Link></li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
      <ResearchDisclaimer compact className="mt-8" />
    </article>
  )
}
