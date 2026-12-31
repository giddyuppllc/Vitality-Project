import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { knowledgeOptions } from '@/lib/vip/knowledge/admin-data'
import { TopicForm } from '@/components/admin/vip/knowledge-forms'

export const dynamic = 'force-dynamic'

export default async function KnowledgeTopicsPage() {
  await requireAdminPage()
  const [topics, names, options] = await Promise.all([
    prisma.knowledgeTopic.findMany({ orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }], take: 500 }),
    getTierLabels(),
    knowledgeOptions(),
  ])
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_30rem]">
      <div className="glass rounded-2xl p-5">
        <h2 className="mb-1 font-semibold">Research topics</h2>
        <p className="mb-4 text-sm text-white/40">Explainers members browse at vitalityproject.vip/research — searchable, tagged, linked to products and videos.</p>
        {topics.length === 0 ? (
          <p className="text-sm text-white/40">No research topics yet. Create the first one with the form.</p>
        ) : (
          <ul className="space-y-2">
            {topics.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] p-3">
                <p className="text-sm">
                  <span className="font-medium">{t.title}</span>{' '}
                  <span className="text-xs text-white/40">
                    · /research/{t.slug} · {names[t.minTier]} and up · {t.published ? 'published' : 'draft'}
                    {t.featured && ' · featured'}
                    {t.tags.length > 0 && ` · ${t.tags.map((x) => `#${x}`).join(' ')}`}
                  </span>
                </p>
                <Link href={`/admin/vip/knowledge/topics/${t.id}`} className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
                  Edit
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <TopicForm products={options.products} videos={options.videos} />
    </div>
  )
}
