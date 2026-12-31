import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { peptideBySlug } from '@/lib/vip/peptides'
import { synopsisStatus, toView } from '@/lib/vip/knowledge/synopses'
import { sourcesOf } from '@/lib/vip/knowledge/links'
import { knowledgeOptions } from '@/lib/vip/knowledge/admin-data'
import { SynopsisForm } from '@/components/admin/vip/knowledge-forms'

export const dynamic = 'force-dynamic'

export default async function SynopsisEditorPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id: productId } = await params
  const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, name: true, slug: true, status: true } })
  if (!product) notFound()
  const [row, topicIds, videoIds, options] = await Promise.all([
    prisma.knowledgeSynopsis.findUnique({ where: { productId } }),
    sourcesOf('TOPIC', 'PRODUCT', productId),
    sourcesOf('VIDEO', 'PRODUCT', productId),
    knowledgeOptions(),
  ])
  const view = row ? toView(row) : null
  const entry = peptideBySlug(product.slug)
  const starter = entry
    ? {
        overview: entry.overview,
        background: entry.researchStatus,
        researchAreas: entry.researchAreas.map((a) => `${a.area} (${a.evidence}): ${a.summary}`),
        references: entry.citations.map((c) => ({ title: `${c.title} ${c.journal}, ${c.year}.`, url: `https://pubmed.ncbi.nlm.nih.gov/${c.pmid}/` })),
      }
    : null
  const status = synopsisStatus(row)

  return (
    <div className="space-y-4">
      <Link href="/admin/vip/knowledge" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All products
      </Link>
      <div>
        <h2 className="text-xl font-semibold">{product.name}</h2>
        <p className="text-sm text-white/40">
          Synopsis {status} · store status {product.status.toLowerCase()} · shown at vitalityproject.vip/peptides/{product.slug}
          {entry ? ' · has a built-in library entry' : ''}
        </p>
      </div>
      <SynopsisForm
        productId={product.id}
        exists={!!row}
        starter={starter}
        topics={options.topics}
        videos={options.videos}
        initial={{
          overview: view?.overview ?? '',
          background: view?.background ?? '',
          researchAreas: view?.researchAreas ?? [],
          references: view?.references ?? [],
          published: row?.published ?? false,
          lastReviewedAt: view?.lastReviewedAt ? view.lastReviewedAt.toISOString().slice(0, 10) : null,
          topicIds,
          videoIds,
        }}
      />
    </div>
  )
}
