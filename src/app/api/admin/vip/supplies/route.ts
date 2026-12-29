import { Prisma } from '@prisma/client'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { SUPPLY_CATEGORY_KEYS, isUploadedImage } from '@/lib/vip/supplies'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'

const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https:\/\/[^\s]+$/i.test(v), 'Links must start with https://')
  .nullish()

const schema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('upsert'),
    id: z.string().max(64).optional(),
    name: z.string().trim().min(1).max(200),
    category: z.enum(SUPPLY_CATEGORY_KEYS),
    description: z.string().trim().max(1000).nullish(),
    affiliateUrl: optionalUrl,
    imageUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => v === '' || isUploadedImage(v), 'Upload the picture here (product photos from other sites cannot be linked)')
      .nullish(),
    active: z.boolean(),
    sortOrder: z.number().int().min(-1000).max(1000).optional(),
  }),
  z.object({ op: z.literal('active'), id: z.string().max(64), active: z.boolean() }),
  z.object({ op: z.literal('move'), id: z.string().max(64), dir: z.enum(['up', 'down']) }),
  z.object({ op: z.literal('delete'), id: z.string().max(64) }),
])

/**
 * POST /api/admin/vip/supplies — create / edit / hide / reorder / delete a
 * clubhouse Supplies item. An empty affiliate link is stored as NULL and the
 * card lists the item without a button.
 */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })
  const d = parsed.data
  let id = 'id' in d && d.id ? d.id : ''
  try {
    if (d.op === 'delete') {
      await prisma.vipSupply.delete({ where: { id: d.id } })
    } else if (d.op === 'active') {
      await prisma.vipSupply.update({ where: { id: d.id }, data: { active: d.active } })
    } else if (d.op === 'move') {
      const row = await prisma.vipSupply.findUniqueOrThrow({ where: { id: d.id } })
      const peers = await prisma.vipSupply.findMany({ where: { category: row.category }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })
      const i = peers.findIndex((p) => p.id === row.id)
      const j = d.dir === 'up' ? i - 1 : i + 1
      if (j >= 0 && j < peers.length) {
        const order = peers.map((p) => p.id)
        ;[order[i], order[j]] = [order[j], order[i]]
        // Renumber the category in steps of 10 so later inserts fit between —
        // in ONE statement, only for the rows whose position changes (was an
        // UPDATE per item in a row).
        const moves = order.map((pid, k) => ({ pid, sortOrder: (k + 1) * 10 })).filter((m) => peers.find((p) => p.id === m.pid)?.sortOrder !== m.sortOrder)
        if (moves.length) {
          await prisma.$executeRaw`UPDATE vip_supplies AS s SET "sortOrder" = d.sort, "updatedAt" = now()
            FROM (VALUES ${Prisma.join(moves.map((m) => Prisma.sql`(${m.pid}::text, ${m.sortOrder}::int)`))}) AS d(id, sort) WHERE s.id = d.id`
        }
      }
    } else {
      const data = {
        name: d.name,
        category: d.category,
        description: d.description || '',
        affiliateUrl: d.affiliateUrl || null,
        imageUrl: d.imageUrl || null,
        active: d.active,
        ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}),
      }
      if (d.id) {
        await prisma.vipSupply.update({ where: { id: d.id }, data })
      } else {
        const last = await prisma.vipSupply.aggregate({ where: { category: d.category }, _max: { sortOrder: true } })
        const row = await prisma.vipSupply.create({ data: { ...data, sortOrder: d.sortOrder ?? (last._max.sortOrder ?? 0) + 10 } })
        id = row.id
      }
    }
  } catch (err) {
    console.error('[admin/vip/supplies]', err)
    return NextResponse.json({ error: 'Not found or failed' }, { status: 404 })
  }
  await logAudit({ userId: gate.userId, action: `vip.supplies.${d.op}`, entityType: 'VipSupply', entityId: id })
  return NextResponse.json({ ok: true, id })
}
