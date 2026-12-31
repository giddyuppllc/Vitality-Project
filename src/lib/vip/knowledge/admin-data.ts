import { prisma } from '@/lib/prisma'
import { getTierLabels } from '@/lib/tier-benefits'

/** Pick-lists for the knowledge admin forms (every product / topic / video / lesson). */
export async function knowledgeOptions() {
  const [products, topics, videos, lessons, names] = await Promise.all([
    prisma.product.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.knowledgeTopic.findMany({ select: { id: true, title: true, published: true }, orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }] }),
    prisma.knowledgeVideo.findMany({ select: { id: true, title: true, published: true, minTier: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] }),
    prisma.vipLesson.findMany({
      select: { id: true, title: true, module: { select: { title: true, course: { select: { title: true } } } } },
      orderBy: [{ module: { course: { title: 'asc' } } }, { module: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
      take: 2000,
    }),
    getTierLabels(),
  ])
  return {
    products: products.map((p) => ({ id: p.id, label: p.name })),
    topics: topics.map((t) => ({ id: t.id, label: t.title, hint: t.published ? undefined : 'draft' })),
    videos: videos.map((v) => ({ id: v.id, label: v.title, hint: v.published ? names[v.minTier] : 'draft' })),
    lessons: lessons.map((l) => ({ id: l.id, label: l.title, hint: `${l.module.course.title} · ${l.module.title}` })),
  }
}
