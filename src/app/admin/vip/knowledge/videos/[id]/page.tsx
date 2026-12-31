import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { targetsOf } from '@/lib/vip/knowledge/links'
import { knowledgeOptions } from '@/lib/vip/knowledge/admin-data'
import { VideoForm } from '@/components/admin/vip/knowledge-forms'

export const dynamic = 'force-dynamic'

export default async function KnowledgeVideoEditor({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const v = await prisma.knowledgeVideo.findUnique({ where: { id } })
  if (!v) notFound()
  const [productIds, topicIds, lessonIds, options, cats] = await Promise.all([
    targetsOf('VIDEO', v.id, 'PRODUCT'),
    targetsOf('VIDEO', v.id, 'TOPIC'),
    targetsOf('VIDEO', v.id, 'LESSON'),
    knowledgeOptions(),
    prisma.knowledgeVideo.findMany({ where: { category: { not: null } }, select: { category: true }, distinct: ['category'] }),
  ])
  return (
    <div className="space-y-4">
      <Link href="/admin/vip/knowledge/videos" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All videos
      </Link>
      <h2 className="text-xl font-semibold">{v.title}</h2>
      <VideoForm
        products={options.products}
        topics={options.topics}
        lessons={options.lessons}
        categories={cats.map((c) => c.category!).sort()}
        previewSrc={v.source === 'FILE' && v.storageKey ? `/api/admin/vip/knowledge/videos/${v.id}/stream` : null}
        initial={{
          id: v.id,
          title: v.title,
          description: v.description,
          source: v.source === 'URL' ? 'URL' : 'FILE',
          file: v.fileName ? { fileName: v.fileName, sizeBytes: Number(v.sizeBytes ?? 0) } : null,
          externalUrl: v.externalUrl ?? '',
          posterUrl: v.posterUrl ?? '',
          durationSeconds: v.durationSeconds,
          category: v.category ?? '',
          tags: v.tags,
          minTier: v.minTier === 'NONE' ? 'CLUB' : v.minTier,
          published: v.published,
          sortOrder: v.sortOrder,
          productIds,
          topicIds,
          lessonIds,
        }}
      />
    </div>
  )
}
