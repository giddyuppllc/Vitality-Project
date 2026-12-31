import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { adminError, optionalImage, parseAdmin, sort, tier } from '@/lib/vip/fitness/admin-api'
import { SLUG_RE, cleanTags, slugify } from '@/lib/vip/knowledge/shared'
import { dropLinks, setSources, setTargets } from '@/lib/vip/knowledge/links'
import { complianceMessage, knowledgeComplianceFlag } from '@/lib/vip/knowledge/compliance'

export const dynamic = 'force-dynamic'

const id = z.string().min(1).max(64)
const schema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('upsert'),
    id: id.optional(),
    title: z.string().trim().min(1).max(160),
    slug: z.string().trim().max(80).optional(),
    summary: z.string().max(2000).default(''),
    body: z.string().max(100000).default(''),
    coverImage: optionalImage,
    tags: z.union([z.array(z.string().max(60)).max(40), z.string().max(1000)]).default([]),
    productIds: z.array(id).max(100).optional(),
    videoIds: z.array(id).max(100).optional(),
    minTier: tier,
    published: z.boolean(),
    featured: z.boolean().default(false),
    sortOrder: sort,
    complianceAck: z.boolean().optional(),
  }),
  z.object({ op: z.literal('delete'), id }),
])

/** POST /api/admin/vip/knowledge/topics — create/update/delete a research topic. */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = await parseAdmin(req, schema)
  if ('error' in parsed) return parsed.error
  const d = parsed.data
  try {
    if (d.op === 'delete') {
      await prisma.knowledgeTopic.delete({ where: { id: d.id } })
      await dropLinks('TOPIC', d.id)
      await logAudit({ userId: gate.userId, action: 'vip.knowledge.topic.delete', entityType: 'KnowledgeTopic', entityId: d.id })
      return NextResponse.json({ ok: true, id: d.id })
    }
    const slug = slugify(d.slug || d.title)
    if (!SLUG_RE.test(slug)) return NextResponse.json({ error: 'Give the topic a title or slug with letters or numbers' }, { status: 400 })
    if (d.published && !d.complianceAck) {
      const flag = knowledgeComplianceFlag(d.title, d.summary, d.body)
      if (flag) return NextResponse.json({ error: complianceMessage(flag), compliance: flag }, { status: 409 })
    }
    const clash = await prisma.knowledgeTopic.findUnique({ where: { slug }, select: { id: true } })
    if (clash && clash.id !== d.id) return NextResponse.json({ error: 'Another topic already uses that slug' }, { status: 409 })
    const existing = d.id ? await prisma.knowledgeTopic.findUnique({ where: { id: d.id }, select: { published: true, publishedAt: true } }) : null
    if (d.id && !existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const data = {
      slug,
      title: d.title,
      summary: d.summary.trim(),
      body: d.body,
      coverImage: d.coverImage || null,
      tags: cleanTags(d.tags),
      minTier: d.minTier,
      published: d.published,
      publishedAt: d.published ? (existing?.published ? existing.publishedAt : new Date()) : null,
      featured: d.featured,
      sortOrder: d.sortOrder ?? 0,
    }
    const row = d.id ? await prisma.knowledgeTopic.update({ where: { id: d.id }, data }) : await prisma.knowledgeTopic.create({ data })
    if (d.productIds) await setTargets('TOPIC', row.id, 'PRODUCT', d.productIds)
    if (d.videoIds) await setSources('VIDEO', 'TOPIC', row.id, d.videoIds)
    await logAudit({
      userId: gate.userId,
      action: `vip.knowledge.topic.${d.id ? 'update' : 'create'}`,
      entityType: 'KnowledgeTopic',
      entityId: row.id,
      metadata: { slug, published: d.published, ...(d.complianceAck ? { complianceAck: true } : {}) },
    })
    return NextResponse.json({ ok: true, id: row.id, slug })
  } catch (err) {
    return adminError(err, 'knowledge/topics')
  }
}
