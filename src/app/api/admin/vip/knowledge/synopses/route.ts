import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { adminError, parseAdmin } from '@/lib/vip/fitness/admin-api'
import { cleanLines, cleanReferences } from '@/lib/vip/knowledge/shared'
import { setSources } from '@/lib/vip/knowledge/links'
import { complianceMessage, knowledgeComplianceFlag } from '@/lib/vip/knowledge/compliance'

export const dynamic = 'force-dynamic'

const id = z.string().min(1).max(64)
const schema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('upsert'),
    productId: id,
    overview: z.string().max(20000).default(''),
    background: z.string().max(20000).default(''),
    researchAreas: z.array(z.string().max(300)).max(40).default([]),
    references: z.array(z.object({ title: z.string().max(300).default(''), url: z.string().max(500) })).max(60).default([]),
    published: z.boolean(),
    /** YYYY-MM-DD, or null to clear. */
    lastReviewedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    topicIds: z.array(id).max(100).optional(),
    videoIds: z.array(id).max(100).optional(),
    complianceAck: z.boolean().optional(),
  }),
  z.object({ op: z.literal('delete'), productId: id }),
])

/**
 * POST /api/admin/vip/knowledge/synopses — create/update/delete the member
 * synopsis for one store product, plus its related topics and videos.
 */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = await parseAdmin(req, schema)
  if ('error' in parsed) return parsed.error
  const d = parsed.data
  try {
    const product = await prisma.product.findUnique({ where: { id: d.productId }, select: { id: true } })
    if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 })

    if (d.op === 'delete') {
      await prisma.knowledgeSynopsis.deleteMany({ where: { productId: d.productId } })
      await logAudit({ userId: gate.userId, action: 'vip.knowledge.synopsis.delete', entityType: 'KnowledgeSynopsis', entityId: d.productId })
      return NextResponse.json({ ok: true })
    }

    const researchAreas = cleanLines(d.researchAreas)
    const references = cleanReferences(d.references)
    if (d.references.some((r) => r.url.trim()) && references.length < d.references.filter((r) => r.url.trim()).length) {
      return NextResponse.json({ error: 'Each reference needs an https link or a DOI (10.xxxx/…)' }, { status: 400 })
    }
    if (d.published && !d.overview.trim()) {
      return NextResponse.json({ error: 'Write an overview before publishing' }, { status: 400 })
    }
    if (d.published && !d.complianceAck) {
      const flag = knowledgeComplianceFlag(d.overview, d.background, ...researchAreas)
      if (flag) return NextResponse.json({ error: complianceMessage(flag), compliance: flag }, { status: 409 })
    }

    const existing = await prisma.knowledgeSynopsis.findUnique({ where: { productId: d.productId }, select: { published: true, publishedAt: true } })
    const data = {
      overview: d.overview.trim(),
      background: d.background.trim(),
      researchAreas,
      references: references as unknown as object[],
      published: d.published,
      publishedAt: d.published ? (existing?.published ? existing.publishedAt : new Date()) : null,
      lastReviewedAt: d.lastReviewedAt ? new Date(`${d.lastReviewedAt}T12:00:00Z`) : null,
      updatedById: gate.userId,
    }
    const row = await prisma.knowledgeSynopsis.upsert({
      where: { productId: d.productId },
      create: { productId: d.productId, ...data },
      update: data,
    })
    if (d.topicIds) await setSources('TOPIC', 'PRODUCT', d.productId, d.topicIds)
    if (d.videoIds) await setSources('VIDEO', 'PRODUCT', d.productId, d.videoIds)
    await logAudit({
      userId: gate.userId,
      action: 'vip.knowledge.synopsis.upsert',
      entityType: 'KnowledgeSynopsis',
      entityId: row.id,
      metadata: { productId: d.productId, published: d.published, ...(d.complianceAck ? { complianceAck: true } : {}) },
    })
    return NextResponse.json({ ok: true, id: row.id })
  } catch (err) {
    return adminError(err, 'knowledge/synopses')
  }
}
