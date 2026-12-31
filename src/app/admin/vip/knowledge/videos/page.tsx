import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { knowledgeOptions } from '@/lib/vip/knowledge/admin-data'
import { formatDuration } from '@/lib/vip/knowledge/shared'
import { formatBytes } from '@/lib/vip/files'
import { VideoForm } from '@/components/admin/vip/knowledge-forms'

export const dynamic = 'force-dynamic'

export default async function KnowledgeVideosPage() {
  await requireAdminPage()
  const [videos, names, options] = await Promise.all([
    prisma.knowledgeVideo.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }], take: 500 }),
    getTierLabels(),
    knowledgeOptions(),
  ])
  const categories = [...new Set(videos.map((v) => v.category).filter((c): c is string => !!c))].sort()
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_30rem]">
      <div className="glass rounded-2xl p-5">
        <h2 className="mb-1 font-semibold">Video library</h2>
        <p className="mb-4 text-sm text-white/40">
          Videos members watch at vitalityproject.vip/videos. Uploaded files are stored on our own server and streamed only to members at the chosen level;
          pick a video on a topic, a product synopsis or a Classroom lesson to embed it there.
        </p>
        {videos.length === 0 ? (
          <p className="text-sm text-white/40">No videos yet. Upload the first one with the form.</p>
        ) : (
          <ul className="space-y-2">
            {videos.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] p-3">
                <p className="text-sm">
                  <span className="font-medium">{v.title}</span>{' '}
                  <span className="text-xs text-white/40">
                    · {v.source === 'FILE' ? (v.fileName ? `${v.fileName}${v.sizeBytes ? ` (${formatBytes(Number(v.sizeBytes))})` : ''}` : 'no file yet') : 'link'}
                    {formatDuration(v.durationSeconds) && ` · ${formatDuration(v.durationSeconds)}`}
                    {v.category && ` · ${v.category}`} · {names[v.minTier]} and up · {v.published ? 'published' : 'draft'}
                  </span>
                </p>
                <Link href={`/admin/vip/knowledge/videos/${v.id}`} className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
                  Edit
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <VideoForm products={options.products} topics={options.topics} lessons={options.lessons} categories={categories} />
    </div>
  )
}
