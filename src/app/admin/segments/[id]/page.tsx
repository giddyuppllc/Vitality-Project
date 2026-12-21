import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { ArrowLeft, Download } from 'lucide-react'
import { SegmentBuilder } from '@/components/admin/segment-builder'

export const dynamic = 'force-dynamic'

interface Props {
  params: Promise<{ id: string }>
}

export default async function EditSegmentPage({ params }: Props) {
  const { id } = await params
  const segment = await prisma.savedSegment.findUnique({ where: { id } })
  if (!segment) notFound()

  const tags = await prisma.tag.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true, color: true },
  })

  return (
    <div>
      <div className="flex items-center gap-4 mb-8">
        <Link
          href="/admin/segments"
          className="text-white/40 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Edit segment</h1>
          <p className="text-white/40 text-sm mt-0.5">{segment.name}</p>
        </div>
        <a
          href={`/api/admin/segments/${id}/customers?format=csv`}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 border border-white/10 text-sm text-white/70 hover:text-white transition-colors"
        >
          <Download className="w-4 h-4" /> Export customers (CSV)
        </a>
      </div>
      <SegmentBuilder mode="edit" id={id} tags={tags} />
    </div>
  )
}
