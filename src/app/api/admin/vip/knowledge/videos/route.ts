import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { adminError, optionalImage, parseAdmin, sort, tier } from '@/lib/vip/fitness/admin-api'
import { cleanTags } from '@/lib/vip/knowledge/shared'
import { dropLinks, setTargets } from '@/lib/vip/knowledge/links'
import { removeVideoFile } from '@/lib/vip/knowledge/storage'
import { complianceMessage, knowledgeComplianceFlag } from '@/lib/vip/knowledge/compliance'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const id = z.string().min(1).max(64)
const schema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('upsert'),
    id: id.optional(),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10000).default(''),
    source: z.enum(['FILE', 'URL']),
    /** A finished chunked upload (/api/admin/vip/knowledge/uploads) to attach. */
    uploadId: id.nullish(),
    externalUrl: z
      .string()
      .trim()
      .max(1000)
      .refine((v) => v === '' || /^https:\/\//i.test(v), 'Video links must be https')
      .nullish(),
    posterUrl: optionalImage,
    durationSeconds: z.number().int().min(0).max(24 * 3600).nullish(),
    category: z.string().trim().max(80).nullish(),
    tags: z.union([z.array(z.string().max(60)).max(40), z.string().max(1000)]).default([]),
    minTier: tier,
    published: z.boolean(),
    sortOrder: sort,
    productIds: z.array(id).max(100).optional(),
    topicIds: z.array(id).max(100).optional(),
    lessonIds: z.array(id).max(100).optional(),
    complianceAck: z.boolean().optional(),
  }),
  z.object({ op: z.literal('delete'), id }),
])

/**
 * POST /api/admin/vip/knowledge/videos — create/update/delete a library
 * video. A self-hosted file is uploaded first in chunks (…/uploads) and
 * attached here by its uploadId; replacing or deleting removes the old file
 * from disk.
 */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = await parseAdmin(req, schema)
  if ('error' in parsed) return parsed.error
  const d = parsed.data
  try {
    if (d.op === 'delete') {
      const v = await prisma.knowledgeVideo.delete({ where: { id: d.id } })
      await dropLinks('VIDEO', d.id)
      await removeVideoFile(v.storageKey)
      await logAudit({ userId: gate.userId, action: 'vip.knowledge.video.delete', entityType: 'KnowledgeVideo', entityId: d.id, metadata: { title: v.title } })
      return NextResponse.json({ ok: true, id: d.id })
    }

    const existing = d.id ? await prisma.knowledgeVideo.findUnique({ where: { id: d.id } }) : null
    if (d.id && !existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    let file: { storageKey: string; fileName: string; mimeType: string; sizeBytes: bigint } | null = null
    if (d.source === 'FILE' && d.uploadId) {
      const up = await prisma.knowledgeUpload.findUnique({ where: { id: d.uploadId } })
      if (!up || !up.completedAt || !up.mimeType) return NextResponse.json({ error: 'That upload is not finished — upload the file again' }, { status: 400 })
      file = { storageKey: up.storageKey, fileName: up.fileName, mimeType: up.mimeType, sizeBytes: up.receivedBytes }
    }
    const hasFile = !!file || !!existing?.storageKey
    if (d.source === 'FILE' && !hasFile) return NextResponse.json({ error: 'Upload a video file, or switch to a video link' }, { status: 400 })
    if (d.source === 'URL' && !d.externalUrl) return NextResponse.json({ error: 'Give the video link (https)' }, { status: 400 })
    if (d.published && !d.complianceAck) {
      const flag = knowledgeComplianceFlag(d.title, d.description)
      if (flag) return NextResponse.json({ error: complianceMessage(flag), compliance: flag }, { status: 409 })
    }

    const data = {
      title: d.title,
      description: d.description.trim(),
      source: d.source,
      externalUrl: d.source === 'URL' ? d.externalUrl || null : null,
      posterUrl: d.posterUrl || null,
      durationSeconds: d.durationSeconds || null,
      category: d.category || null,
      tags: cleanTags(d.tags),
      minTier: d.minTier,
      published: d.published,
      publishedAt: d.published ? (existing?.published ? existing.publishedAt : new Date()) : null,
      sortOrder: d.sortOrder ?? 0,
      ...(file ? { ...file, uploadedById: gate.userId } : {}),
      // Switching to a link drops the stored file.
      ...(d.source === 'URL' ? { storageKey: null, fileName: null, mimeType: null, sizeBytes: null } : {}),
    }
    const row = existing ? await prisma.knowledgeVideo.update({ where: { id: existing.id }, data }) : await prisma.knowledgeVideo.create({ data })
    if (file && d.uploadId) await prisma.knowledgeUpload.delete({ where: { id: d.uploadId } }).catch(() => undefined)
    if (existing?.storageKey && existing.storageKey !== row.storageKey) await removeVideoFile(existing.storageKey)

    if (d.productIds) await setTargets('VIDEO', row.id, 'PRODUCT', d.productIds)
    if (d.topicIds) await setTargets('VIDEO', row.id, 'TOPIC', d.topicIds)
    if (d.lessonIds) await setTargets('VIDEO', row.id, 'LESSON', d.lessonIds)
    await logAudit({
      userId: gate.userId,
      action: `vip.knowledge.video.${existing ? 'update' : 'create'}`,
      entityType: 'KnowledgeVideo',
      entityId: row.id,
      metadata: { title: row.title, source: row.source, published: row.published, ...(file ? { newFile: file.fileName } : {}), ...(d.complianceAck ? { complianceAck: true } : {}) },
    })
    return NextResponse.json({ ok: true, id: row.id })
  } catch (err) {
    return adminError(err, 'knowledge/videos')
  }
}
