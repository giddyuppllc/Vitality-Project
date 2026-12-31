import { prisma } from '@/lib/prisma'

/**
 * Links between knowledge items (KnowledgeLink). Only these pairs exist:
 *   TOPIC → PRODUCT   a research topic about a store product
 *   VIDEO → PRODUCT   a video shown on a product synopsis
 *   VIDEO → TOPIC     a video embedded on a research topic
 *   VIDEO → LESSON    a video embedded in a Classroom lesson
 * Either end can edit the same rows: the synopsis editor sets TOPIC→PRODUCT
 * and VIDEO→PRODUCT for its product, the topic editor sets TOPIC→PRODUCT for
 * the topic and VIDEO→TOPIC for its videos, and so on.
 */
export type LinkSource = 'TOPIC' | 'VIDEO'
export type LinkTarget = 'PRODUCT' | 'TOPIC' | 'LESSON'

const ALLOWED = new Set(['TOPIC:PRODUCT', 'VIDEO:PRODUCT', 'VIDEO:TOPIC', 'VIDEO:LESSON'])

function check(source: LinkSource, target: LinkTarget) {
  if (!ALLOWED.has(`${source}:${target}`)) throw new Error(`Unsupported link ${source}→${target}`)
}

const uniq = (ids: string[]) => [...new Set(ids.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 64))].slice(0, 100)

/** Replace every target of one source (e.g. all products a topic is about). Order = sortOrder. */
export async function setTargets(source: LinkSource, sourceId: string, target: LinkTarget, targetIds: string[]) {
  check(source, target)
  const ids = uniq(targetIds)
  await prisma.$transaction([
    prisma.knowledgeLink.deleteMany({ where: { sourceType: source, sourceId, targetType: target, targetId: { notIn: ids } } }),
    ...ids.map((targetId, i) =>
      prisma.knowledgeLink.upsert({
        where: { sourceType_sourceId_targetType_targetId: { sourceType: source, sourceId, targetType: target, targetId } },
        create: { sourceType: source, sourceId, targetType: target, targetId, sortOrder: i },
        update: { sortOrder: i },
      }),
    ),
  ])
}

/** Replace every source linked to one target (e.g. all videos on a product). Order = sortOrder. */
export async function setSources(source: LinkSource, target: LinkTarget, targetId: string, sourceIds: string[]) {
  check(source, target)
  const ids = uniq(sourceIds)
  await prisma.$transaction([
    prisma.knowledgeLink.deleteMany({ where: { sourceType: source, targetType: target, targetId, sourceId: { notIn: ids } } }),
    ...ids.map((sourceId, i) =>
      prisma.knowledgeLink.upsert({
        where: { sourceType_sourceId_targetType_targetId: { sourceType: source, sourceId, targetType: target, targetId } },
        create: { sourceType: source, sourceId, targetType: target, targetId, sortOrder: i },
        update: { sortOrder: i },
      }),
    ),
  ])
}

export async function targetsOf(source: LinkSource, sourceId: string, target: LinkTarget): Promise<string[]> {
  const rows = await prisma.knowledgeLink.findMany({
    where: { sourceType: source, sourceId, targetType: target },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { targetId: true },
  })
  return rows.map((r) => r.targetId)
}

export async function sourcesOf(source: LinkSource, target: LinkTarget, targetId: string): Promise<string[]> {
  const rows = await prisma.knowledgeLink.findMany({
    where: { sourceType: source, targetType: target, targetId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { sourceId: true },
  })
  return rows.map((r) => r.sourceId)
}

/** Remove every link that touches an item (it was deleted). */
export async function dropLinks(type: 'TOPIC' | 'VIDEO' | 'PRODUCT' | 'LESSON', id: string) {
  await prisma.knowledgeLink.deleteMany({
    where: { OR: [{ sourceType: type, sourceId: id }, { targetType: type, targetId: id }] },
  })
}
