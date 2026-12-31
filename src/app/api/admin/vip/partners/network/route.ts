import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import {
  AnnounceError,
  announcePartner,
  galleryItemSchema,
  imageUrl,
  offerItemSchema,
  readItems,
  readTierValues,
  reorderPartners,
  socialSchema,
  tierValuesSchema,
} from '@/lib/vip/partner-network'

export const dynamic = 'force-dynamic'

/**
 * Admin API for participating partners (profile, products, per-tier offers,
 * directory order, announcements). The points side (partner row, staff) stays
 * on /api/admin/vip/partners. Every write is audit-logged.
 *
 * GET  ?partnerId=…  → profile, products, offers, announcements
 * POST { op, … }
 */
export async function GET(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const partnerId = req.nextUrl.searchParams.get('partnerId') ?? ''
  const partner = await prisma.vipPartner.findUnique({ where: { id: partnerId } })
  if (!partner) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const [profile, products, offers, announcements] = await Promise.all([
    prisma.vipPartnerProfile.findUnique({ where: { partnerId } }),
    prisma.vipPartnerProduct.findMany({ where: { partnerId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.vipPartnerOffer.findMany({ where: { partnerId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.vipPartnerAnnouncement.findMany({ where: { partnerId }, orderBy: { createdAt: 'desc' }, take: 50 }),
  ])
  return NextResponse.json({ partner, profile, products, offers, announcements })
}

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null)
const optUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || /^https?:\/\/\S+$/.test(v), 'Links must start with https://')
  .nullish()
  .transform((v) => v || null)
const optImage = z
  .union([imageUrl, z.literal('')])
  .nullish()
  .transform((v) => v || null)
const optDate = z
  .string()
  .trim()
  .nullish()
  .transform((v, ctx) => {
    if (!v) return null
    const d = new Date(v)
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: 'custom', message: 'Invalid date' })
      return z.NEVER
    }
    return d
  })
const id = z.string().min(1).max(40)
const tierEnum = z.enum(['CLUB', 'PLUS', 'PREMIUM'])

const profileFields = z.object({
  tagline: optText(160),
  synopsis: z.string().trim().max(20_000).default(''),
  coverUrl: optImage,
  gallery: z.array(galleryItemSchema).max(24).default([]),
  videoFileId: optText(40),
  videoUrl: optUrl,
  contactEmail: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .refine((v) => !v || z.string().email().safeParse(v).success, 'Contact email is not valid')
    .nullish()
    .transform((v) => v || null),
  contactPhone: optText(40),
  location: optText(200),
  socials: z.array(socialSchema).max(12).default([]),
  published: z.boolean(),
  featured: z.boolean(),
  sortOrder: z.number().int().min(-100_000).max(100_000).default(0),
})

const productFields = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default(''),
  sku: optText(60),
  imageUrl: optImage,
  linkUrl: optUrl,
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(-100_000).max(100_000).default(0),
})

const offerFields = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(4000).default(''),
    terms: z.string().trim().max(4000).default(''),
    kind: z.enum(['PERCENT', 'SKU']),
    redeemMethod: z.enum(['ONLINE', 'CODE', 'IN_PERSON']),
    redeemUrl: optUrl,
    code: optText(60),
    tierValues: tierValuesSchema,
    items: z.array(offerItemSchema).max(60).default([]),
    startsAt: optDate,
    endsAt: optDate,
    active: z.boolean(),
    sortOrder: z.number().int().min(-100_000).max(100_000).default(0),
  })
  .superRefine((o, ctx) => {
    const tiers = Object.keys(o.tierValues)
    if (!tiers.length) ctx.addIssue({ code: 'custom', message: 'Turn the offer on for at least one level.' })
    if (o.kind === 'PERCENT') {
      for (const t of tiers) {
        const v = o.tierValues[t as 'CLUB']
        if (v?.percent === null || v?.percent === undefined) ctx.addIssue({ code: 'custom', message: `Enter the percent off for every level the offer is on (${t}).` })
      }
    } else {
      if (!o.items.length) ctx.addIssue({ code: 'custom', message: 'Add at least one product to a product (SKU) offer.' })
    }
    if (o.redeemMethod === 'ONLINE' && !o.redeemUrl) ctx.addIssue({ code: 'custom', message: 'An online offer needs the shop link.' })
    if (o.startsAt && o.endsAt && o.endsAt <= o.startsAt) ctx.addIssue({ code: 'custom', message: 'The end date must be after the start.' })
  })

const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('profile.save'), partnerId: id, profile: profileFields }),
  z.object({ op: z.literal('product.create'), partnerId: id, product: productFields }),
  z.object({ op: z.literal('product.update'), id, product: productFields }),
  z.object({ op: z.literal('product.delete'), id }),
  z.object({ op: z.literal('offer.create'), partnerId: id, offer: offerFields }),
  z.object({ op: z.literal('offer.update'), id, offer: offerFields }),
  z.object({ op: z.literal('offer.delete'), id }),
  z.object({ op: z.literal('reorder'), kind: z.enum(['partners', 'products', 'offers']), ids: z.array(id).min(1).max(500) }),
  z.object({
    op: z.literal('announce'),
    partnerId: id,
    idempotencyKey: z.string().trim().min(8).max(80),
    title: z.string().trim().min(2).max(160),
    body: z.string().trim().max(2000).default(''),
    tiers: z.array(tierEnum).min(1),
    sendEmail: z.boolean().default(false),
    again: z.boolean().default(false),
  }),
])

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Invalid request')
  const d = parsed.data
  const audit = (action: string, entityType: string, entityId: string, metadata?: unknown) =>
    logAudit({ userId: gate.userId, action, entityType, entityId, metadata: metadata as Record<string, unknown> })
  const partnerExists = async (pid: string) => !!(await prisma.vipPartner.findUnique({ where: { id: pid }, select: { id: true } }))

  switch (d.op) {
    case 'profile.save': {
      if (!(await partnerExists(d.partnerId))) return bad('Partner not found', 404)
      if (d.profile.videoFileId) {
        const f = await prisma.vipFile.findUnique({ where: { id: d.profile.videoFileId }, select: { mimeType: true } })
        if (!f || f.mimeType !== 'video/mp4') return bad('The video must be an uploaded MP4 file.')
      }
      const before = await prisma.vipPartnerProfile.findUnique({ where: { partnerId: d.partnerId } })
      const data = { ...d.profile, gallery: d.profile.gallery, socials: d.profile.socials }
      const profile = await prisma.vipPartnerProfile.upsert({ where: { partnerId: d.partnerId }, update: data, create: { partnerId: d.partnerId, ...data } })
      await audit('vip.partner.profile.save', 'VipPartnerProfile', profile.id, {
        partnerId: d.partnerId,
        before: before ? { published: before.published, featured: before.featured, sortOrder: before.sortOrder } : null,
        after: { published: profile.published, featured: profile.featured, sortOrder: profile.sortOrder },
      })
      return NextResponse.json({ ok: true, profile })
    }
    case 'product.create': {
      if (!(await partnerExists(d.partnerId))) return bad('Partner not found', 404)
      const product = await prisma.vipPartnerProduct.create({ data: { partnerId: d.partnerId, ...d.product } })
      await audit('vip.partner.products.create', 'VipPartnerProduct', product.id, { partnerId: d.partnerId, name: product.name })
      return NextResponse.json({ ok: true, product }, { status: 201 })
    }
    case 'product.update': {
      const { count } = await prisma.vipPartnerProduct.updateMany({ where: { id: d.id }, data: d.product })
      if (!count) return bad('Not found', 404)
      await audit('vip.partner.products.update', 'VipPartnerProduct', d.id, d.product)
      return NextResponse.json({ ok: true })
    }
    case 'product.delete': {
      const { count } = await prisma.vipPartnerProduct.deleteMany({ where: { id: d.id } })
      if (!count) return bad('Not found', 404)
      await audit('vip.partner.products.delete', 'VipPartnerProduct', d.id)
      return NextResponse.json({ ok: true })
    }
    case 'offer.create': {
      if (!(await partnerExists(d.partnerId))) return bad('Partner not found', 404)
      const offer = await prisma.vipPartnerOffer.create({ data: { partnerId: d.partnerId, ...d.offer } })
      await audit('vip.partner.offer.create', 'VipPartnerOffer', offer.id, { partnerId: d.partnerId, ...d.offer })
      return NextResponse.json({ ok: true, offer }, { status: 201 })
    }
    case 'offer.update': {
      const before = await prisma.vipPartnerOffer.findUnique({ where: { id: d.id } })
      if (!before) return bad('Not found', 404)
      const offer = await prisma.vipPartnerOffer.update({ where: { id: d.id }, data: d.offer })
      await audit('vip.partner.offer.update', 'VipPartnerOffer', d.id, {
        before: { tierValues: readTierValues(before.tierValues), items: readItems(before.items), active: before.active, code: before.code },
        after: d.offer,
      })
      return NextResponse.json({ ok: true, offer })
    }
    case 'offer.delete': {
      const { count } = await prisma.vipPartnerOffer.deleteMany({ where: { id: d.id } })
      if (!count) return bad('Not found', 404)
      await audit('vip.partner.offer.delete', 'VipPartnerOffer', d.id)
      return NextResponse.json({ ok: true })
    }
    case 'reorder': {
      if (d.kind === 'partners') await reorderPartners(d.ids)
      else {
        const model = d.kind === 'products' ? prisma.vipPartnerProduct : prisma.vipPartnerOffer
        await prisma.$transaction(d.ids.map((rid, i) => (model as typeof prisma.vipPartnerProduct).updateMany({ where: { id: rid }, data: { sortOrder: i } })))
      }
      await audit(`vip.partner.reorder.${d.kind}`, 'VipPartner', d.ids[0], { ids: d.ids })
      return NextResponse.json({ ok: true })
    }
    case 'announce': {
      try {
        const r = await announcePartner({ ...d, adminId: gate.userId })
        return NextResponse.json({ ok: true, duplicate: r.duplicate, announcement: r.announcement }, { status: r.duplicate ? 200 : 201 })
      } catch (e) {
        if (e instanceof AnnounceError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status })
        throw e
      }
    }
  }
}

