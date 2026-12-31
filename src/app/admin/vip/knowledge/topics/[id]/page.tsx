import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { sourcesOf, targetsOf } from '@/lib/vip/knowledge/links'
import { knowledgeOptions } from '@/lib/vip/knowledge/admin-data'
import { TopicForm } from '@/components/admin/vip/knowledge-forms'

export const dynamic = 'force-dynamic'

export default async function KnowledgeTopicEditor({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const t = await prisma.knowledgeTopic.findUnique({ where: { id } })
  if (!t) notFound()
  const [productIds, videoIds, options] = await Promise.all([targetsOf('TOPIC', t.id, 'PRODUCT'), sourcesOf('VIDEO', 'TOPIC', t.id), knowledgeOptions()])
  return (
    <div className="space-y-4">
      <Link href="/admin/vip/knowledge/topics" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All research topics
      </Link>
      <h2 className="text-xl font-semibold">{t.title}</h2>
      <TopicForm
        products={options.products}
        videos={options.videos}
        initial={{
          id: t.id,
          title: t.title,
          slug: t.slug,
          summary: t.summary,
          body: t.body,
          coverImage: t.coverImage ?? '',
          tags: t.tags,
          minTier: t.minTier === 'NONE' ? 'CLUB' : t.minTier,
          published: t.published,
          featured: t.featured,
          sortOrder: t.sortOrder,
          productIds,
          videoIds,
        }}
      />
    </div>
  )
}
