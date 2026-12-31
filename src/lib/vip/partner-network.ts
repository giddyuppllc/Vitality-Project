import { z } from 'zod'
import type { MembershipTier, Prisma, VipPartner, VipPartnerOffer, VipPartnerProduct, VipPartnerProfile } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PAID_TIERS, TIER_RANK } from './access'
import { isVipMediaUrl } from './media'
import { notify, notifyContext, loadRecipient, type NotifyResult } from './notification-center'
import { logAudit } from '@/lib/audit'
import { videoEmbed } from './text'

/**
 * Participating partners — the member-facing side of the partner network
 * (lib/vip/partners.ts is the points side: staff portal, earn/redeem,
 * statements). A VipPartner gets:
 *
 *   VipPartnerProfile   cover, gallery, video, tagline, synopsis, contact,
 *                       socials, published/featured/sort order
 *   VipPartnerProduct   the partner's products / services
 *   VipPartnerOffer     per-tier member pricing: PERCENT (x% per level) or
 *                       SKU (listed products, a member price or % per level),
 *                       each level with an optional own code
 *   VipPartnerAnnouncement  "new participating partner" notices
 *
 * Members see only THEIR level's value and code; higher levels' values are
 * shown without codes (what an upgrade adds). A partner with no profile row
 * is a points-only partner and stays listed as before; a profile row in
 * draft hides the partner from members until it is published.
 */

export type PaidTier = (typeof PAID_TIERS)[number]

// ─── Stored JSON shapes (validated on every write, re-parsed on read) ───────

const httpsUrl = z.string().trim().max(500).regex(/^https?:\/\/\S+$/, 'Links must start with https://')
export const imageUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => isVipMediaUrl(v) || /^https:\/\/\S+$/.test(v), 'Images must be uploaded or an https:// link')

const optStr = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null)

export const tierValueSchema = z.object({
  percent: z.number().min(0).max(100).nullish().transform((v) => (v === undefined ? null : v)),
  code: optStr(60),
  note: optStr(200),
})
export type TierValue = z.infer<typeof tierValueSchema>

export const tierValuesSchema = z
  .object({ CLUB: tierValueSchema.nullish(), PLUS: tierValueSchema.nullish(), PREMIUM: tierValueSchema.nullish() })
  .transform((o) => {
    const out: Partial<Record<PaidTier, TierValue>> = {}
    for (const t of PAID_TIERS) if (o[t]) out[t] = o[t]!
    return out
  })
export type TierValues = Partial<Record<PaidTier, TierValue>>

const itemTierSchema = z.object({
  priceCents: z.number().int().min(0).max(10_000_000).nullish().transform((v) => v ?? null),
  percent: z.number().min(0).max(100).nullish().transform((v) => v ?? null),
})
export const offerItemSchema = z.object({
  productId: optStr(40),
  name: z.string().trim().min(1).max(120),
  sku: optStr(60),
  regularCents: z.number().int().min(0).max(10_000_000).nullish().transform((v) => v ?? null),
  tiers: z
    .object({ CLUB: itemTierSchema.nullish(), PLUS: itemTierSchema.nullish(), PREMIUM: itemTierSchema.nullish() })
    .transform((o) => {
      const out: Partial<Record<PaidTier, { priceCents: number | null; percent: number | null }>> = {}
      for (const t of PAID_TIERS) if (o[t] && (o[t]!.priceCents !== null || o[t]!.percent !== null)) out[t] = o[t]!
      return out
    }),
})
export type OfferItem = z.infer<typeof offerItemSchema>

export const galleryItemSchema = z.object({ url: imageUrl, caption: optStr(200) })
export type GalleryItem = z.infer<typeof galleryItemSchema>
export const socialSchema = z.object({ label: z.string().trim().min(1).max(40), url: httpsUrl })
export type SocialLink = z.infer<typeof socialSchema>

function parseArr<T>(schema: z.ZodType<T>, v: unknown): T[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((x) => {
    const r = schema.safeParse(x)
    return r.success ? [r.data] : []
  })
}

export function readTierValues(v: unknown): TierValues {
  const r = tierValuesSchema.safeParse(v ?? {})
  return r.success ? r.data : {}
}
export const readItems = (v: unknown) => parseArr(offerItemSchema, v)
export const readGallery = (v: unknown) => parseArr(galleryItemSchema, v)
export const readSocials = (v: unknown) => parseArr(socialSchema, v)

// ─── Offer resolution ───────────────────────────────────────────────────────

export function offerLive(o: Pick<VipPartnerOffer, 'active' | 'startsAt' | 'endsAt'>, now = new Date()): boolean {
  if (!o.active) return false
  if (o.startsAt && o.startsAt > now) return false
  if (o.endsAt && o.endsAt <= now) return false
  return true
}

/** The tiers an offer is set up for, lowest first. */
export function offerTiers(o: Pick<VipPartnerOffer, 'tierValues'>): PaidTier[] {
  const tv = readTierValues(o.tierValues)
  return PAID_TIERS.filter((t) => !!tv[t])
}

export interface ResolvedItem {
  name: string
  sku: string | null
  productId: string | null
  regularCents: number | null
  priceCents: number | null
  percent: number | null
}

export interface TierOfferValue {
  tier: PaidTier
  percent: number | null
  note: string | null
  items: ResolvedItem[]
}

export interface MemberOffer {
  id: string
  title: string
  description: string
  terms: string
  kind: VipPartnerOffer['kind']
  redeemMethod: VipPartnerOffer['redeemMethod']
  redeemUrl: string | null
  startsAt: string | null
  endsAt: string | null
  /** The viewer's own level (null = the offer starts at a higher level). */
  mine: (TierOfferValue & { code: string | null }) | null
  /** Higher levels' values, never their codes. */
  higher: TierOfferValue[]
}

function valueFor(o: VipPartnerOffer, tier: PaidTier, tv: TierValues): TierOfferValue {
  const v = tv[tier]!
  const items: ResolvedItem[] =
    o.kind === 'SKU'
      ? readItems(o.items).flatMap((it) => {
          const x = it.tiers[tier]
          return x ? [{ name: it.name, sku: it.sku, productId: it.productId, regularCents: it.regularCents, priceCents: x.priceCents, percent: x.percent }] : []
        })
      : []
  return { tier, percent: o.kind === 'PERCENT' ? v.percent : null, note: v.note, items }
}

/**
 * What a member on `tier` sees of an offer. null = not shown at all (inactive,
 * outside its dates, or no level at or above theirs has it). Admins preview
 * as a chosen tier through the same function.
 */
export function resolveOffer(o: VipPartnerOffer, tier: MembershipTier, now = new Date()): MemberOffer | null {
  if (!offerLive(o, now)) return null
  const tv = readTierValues(o.tierValues)
  const rank = TIER_RANK[tier]
  const mineTier = tier !== 'NONE' && tv[tier as PaidTier] ? (tier as PaidTier) : null
  const higher = PAID_TIERS.filter((t) => TIER_RANK[t] > rank && tv[t]).map((t) => valueFor(o, t, tv))
  if (!mineTier && higher.length === 0) return null
  const mine = mineTier ? { ...valueFor(o, mineTier, tv), code: tv[mineTier]!.code ?? o.code ?? null } : null
  return {
    id: o.id,
    title: o.title,
    description: o.description,
    terms: o.terms,
    kind: o.kind,
    redeemMethod: o.redeemMethod,
    redeemUrl: o.redeemUrl,
    startsAt: o.startsAt?.toISOString() ?? null,
    endsAt: o.endsAt?.toISOString() ?? null,
    mine,
    higher,
  }
}

/** A one-line headline for a value ("20% off", "Member pricing on 3 items"). */
export function valueHeadline(v: Pick<TierOfferValue, 'percent' | 'items'>): string {
  if (v.percent !== null && v.percent !== undefined) return `${trimPct(v.percent)}% off`
  if (v.items.length) {
    const pcts = v.items.map((i) => i.percent).filter((p): p is number => p !== null)
    if (pcts.length === v.items.length && pcts.length) return `Up to ${trimPct(Math.max(...pcts))}% off ${v.items.length === 1 ? v.items[0].name : `${v.items.length} items`}`
    return `Member pricing on ${v.items.length === 1 ? v.items[0].name : `${v.items.length} items`}`
  }
  return 'Member offer'
}

const trimPct = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

// ─── Directory + profile reads ──────────────────────────────────────────────

export interface DirectoryCard {
  id: string
  slug: string
  name: string
  logoUrl: string | null
  coverUrl: string | null
  tagline: string | null
  description: string
  category: string | null
  location: string | null
  featured: boolean
  earnPointsPerDollar: number
  allowRedemption: boolean
  /** Best headline for the viewer's own level, if any offer is open to them. */
  myHeadline: string | null
  offerCount: number
  /** An offer opens at a higher level only. */
  upsell: boolean
}

const visibleToMembers = (profile: VipPartnerProfile | undefined) => !profile || profile.published

export async function listPartnerNetwork(
  tier: MembershipTier,
  opts: { q?: string | null; category?: string | null; now?: Date } = {},
): Promise<{ partners: DirectoryCard[]; categories: string[] }> {
  const now = opts.now ?? new Date()
  const partners = await prisma.vipPartner.findMany({ where: { active: true } })
  const ids = partners.map((p) => p.id)
  const [profiles, offers] = await Promise.all([
    prisma.vipPartnerProfile.findMany({ where: { partnerId: { in: ids } } }),
    prisma.vipPartnerOffer.findMany({ where: { partnerId: { in: ids }, active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
  ])
  const prof = new Map(profiles.map((p) => [p.partnerId, p]))
  const visible = partners.filter((p) => visibleToMembers(prof.get(p.id)))
  const categories = [...new Set(visible.map((p) => p.category?.trim()).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b))
  const q = opts.q?.trim().toLowerCase() || ''
  const cat = opts.category?.trim().toLowerCase() || ''
  const cards = visible
    .filter((p) => !cat || (p.category ?? '').trim().toLowerCase() === cat)
    .map((p): DirectoryCard & { sortOrder: number; hay: string } => {
      const pr = prof.get(p.id)
      const mine = offers.filter((o) => o.partnerId === p.id).map((o) => resolveOffer(o, tier, now)).filter((o): o is MemberOffer => !!o)
      const own = mine.filter((o) => o.mine)
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        logoUrl: p.logoUrl,
        coverUrl: pr?.coverUrl ?? null,
        tagline: pr?.tagline ?? null,
        description: p.description,
        category: p.category,
        location: pr?.location ?? p.address,
        featured: !!pr?.featured,
        earnPointsPerDollar: p.earnPointsPerDollar,
        allowRedemption: p.allowRedemption,
        myHeadline: own.length ? valueHeadline(own[0].mine!) : null,
        offerCount: own.length,
        upsell: mine.some((o) => !o.mine),
        sortOrder: pr?.sortOrder ?? 0,
        hay: [p.name, p.category, p.description, pr?.tagline, pr?.synopsis, pr?.location].join(' ').toLowerCase(),
      }
    })
    .filter((c) => !q || c.hay.includes(q))
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  return { partners: cards.map(({ sortOrder: _s, hay: _h, ...c }) => c), categories }
}

export interface PartnerPage {
  partner: VipPartner
  profile: VipPartnerProfile | null
  gallery: GalleryItem[]
  socials: SocialLink[]
  products: VipPartnerProduct[]
  offers: MemberOffer[]
  video: { kind: 'file'; src: string } | { kind: 'embed'; src: string } | null
}

/**
 * The partner profile as a member on `tier` sees it. null = not visible
 * (unknown, inactive, or a draft profile). `preview` (admins) shows drafts
 * and inactive partners too.
 */
export async function getPartnerPage(
  slug: string,
  tier: MembershipTier,
  opts: { preview?: boolean; now?: Date; videoSrc?: (fileId: string) => string } = {},
): Promise<PartnerPage | null> {
  const partner = await prisma.vipPartner.findUnique({ where: { slug } })
  if (!partner) return null
  return partnerPageFor(partner, tier, opts)
}

export async function partnerPageFor(
  partner: VipPartner,
  tier: MembershipTier,
  opts: { preview?: boolean; now?: Date; videoSrc?: (fileId: string) => string } = {},
): Promise<PartnerPage | null> {
  const [profile, products, offers] = await Promise.all([
    prisma.vipPartnerProfile.findUnique({ where: { partnerId: partner.id } }),
    prisma.vipPartnerProduct.findMany({ where: { partnerId: partner.id, ...(opts.preview ? {} : { active: true }) }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.vipPartnerOffer.findMany({ where: { partnerId: partner.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
  ])
  if (!opts.preview && (!partner.active || !visibleToMembers(profile ?? undefined))) return null
  const now = opts.now ?? new Date()
  let video: PartnerPage['video'] = null
  if (profile?.videoFileId) video = { kind: 'file', src: opts.videoSrc ? opts.videoSrc(profile.videoFileId) : `/api/vip/partners/video/${profile.videoFileId}` }
  else if (profile?.videoUrl) {
    const e = videoEmbed(profile.videoUrl)
    if (e?.kind === 'iframe') video = { kind: 'embed', src: e.src }
  }
  return {
    partner,
    profile,
    gallery: readGallery(profile?.gallery),
    socials: readSocials(profile?.socials),
    products,
    offers: offers.map((o) => resolveOffer(o, tier, now)).filter((o): o is MemberOffer => !!o),
    video,
  }
}

/** May a member play this uploaded video? Only when a visible partner profile uses it. */
export async function partnerVideoVisible(fileId: string): Promise<boolean> {
  const profile = await prisma.vipPartnerProfile.findFirst({ where: { videoFileId: fileId, published: true }, select: { partnerId: true } })
  if (!profile) return false
  return !!(await prisma.vipPartner.findFirst({ where: { id: profile.partnerId, active: true }, select: { id: true } }))
}

/** Is `url` an uploaded image used by some partner record? (Admin preview route.) */
export async function isPartnerImage(url: string): Promise<boolean> {
  if (!isVipMediaUrl(url)) return false
  const [p, pr, prod] = await Promise.all([
    prisma.vipPartner.count({ where: { logoUrl: url } }),
    prisma.vipPartnerProfile.count({ where: { OR: [{ coverUrl: url }, { gallery: { array_contains: [{ url }] } }] } }),
    prisma.vipPartnerProduct.count({ where: { imageUrl: url } }),
  ])
  return p + pr + prod > 0
}

// ─── Announcements ──────────────────────────────────────────────────────────

export const ANNOUNCE_TYPE = 'partner.announced'

export class AnnounceError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public extra: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

export const partnerHref = (slug: string) => `/rewards/partners/${encodeURIComponent(slug)}`

/**
 * Publish a "new participating partner" notice to active members on `tiers`
 * (in-app, and by email when `sendEmail` — the email also needs its switch on
 * at /admin/vip/notifications and respects each member's email choices).
 *
 * Never twice by accident:
 *   - the same idempotencyKey (one per form load / click) returns the first
 *     announcement and sends nothing;
 *   - a partner that was announced before needs `again: true`;
 *   - each member's notice and email is claimed once by the notification
 *     centre — per announcement, and per partner for a first announcement
 *     (two first announcements racing from two tabs reach a member once) —
 *     so a retry of a half-finished run skips everyone already reached.
 */
export async function announcePartner(input: {
  partnerId: string
  idempotencyKey: string
  title: string
  body: string
  tiers: PaidTier[]
  sendEmail: boolean
  again?: boolean
  adminId: string
}) {
  const partner = await prisma.vipPartner.findUnique({ where: { id: input.partnerId } })
  if (!partner) throw new AnnounceError('not_found', 'Partner not found', 404)
  const existing = await prisma.vipPartnerAnnouncement.findUnique({ where: { idempotencyKey: input.idempotencyKey } })
  if (existing) {
    if (existing.partnerId !== partner.id) throw new AnnounceError('key_reused', 'That announcement key belongs to another partner.', 409)
    return { announcement: existing, duplicate: true }
  }
  if (!partner.active) throw new AnnounceError('inactive', 'Turn the partner on (Active) before announcing it.', 409)
  const profile = await prisma.vipPartnerProfile.findUnique({ where: { partnerId: partner.id } })
  if (profile && !profile.published) throw new AnnounceError('draft', 'Publish the partner profile before announcing it — members would open a hidden page.', 409)
  const tiers = PAID_TIERS.filter((t) => input.tiers.includes(t))
  if (!tiers.length) throw new AnnounceError('no_tiers', 'Pick at least one level to announce to.', 400)
  const last = await prisma.vipPartnerAnnouncement.findFirst({ where: { partnerId: partner.id }, orderBy: { createdAt: 'desc' } })
  if (last && !input.again) {
    throw new AnnounceError('already_announced', `${partner.name} was already announced on ${last.createdAt.toISOString().slice(0, 10)}. Tick “Announce again” to send another.`, 409, {
      lastId: last.id,
    })
  }

  const ctx = await notifyContext()
  const emailSwitch = ctx.toggles.get(ANNOUNCE_TYPE)?.email ?? false
  const emailNote = !input.sendEmail ? 'Email not requested' : !emailSwitch ? 'Email is switched off for “New participating partner” at Clubhouse → Notifications' : null

  // Claim the key first — INSERT … ON CONFLICT DO NOTHING, like the
  // notification centre's delivery claims: two clicks at once, one row.
  const newId = `pa_${crypto.randomUUID()}`
  const claimed = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO vip_partner_announcements (id, "partnerId", "idempotencyKey", title, body, tiers, "sendEmail", again, "emailNote", "createdById", status, "createdAt")
    VALUES (${newId}, ${partner.id}, ${input.idempotencyKey}, ${input.title}, ${input.body}, ${tiers as string[]}::text[], ${input.sendEmail}, ${!!last}, ${emailNote}, ${input.adminId}, 'SENDING', now())
    ON CONFLICT ("idempotencyKey") DO NOTHING
    RETURNING id`
  if (!claimed.length) {
    const won = await prisma.vipPartnerAnnouncement.findUniqueOrThrow({ where: { idempotencyKey: input.idempotencyKey } })
    return { announcement: won, duplicate: true }
  }
  const announcement = { id: claimed[0].id }
  await logAudit({
    userId: input.adminId,
    action: 'vip.partner.announce',
    entityType: 'VipPartnerAnnouncement',
    entityId: announcement.id,
    metadata: { partnerId: partner.id, tiers, sendEmail: input.sendEmail, again: !!input.again },
  })
  return { announcement: await deliverAnnouncement(announcement.id, ctx), duplicate: false }
}

/** Fan-out (also safe to re-run for an unfinished announcement). */
export async function deliverAnnouncement(id: string, ctx?: Awaited<ReturnType<typeof notifyContext>>) {
  const a = await prisma.vipPartnerAnnouncement.findUniqueOrThrow({ where: { id } })
  const partner = await prisma.vipPartner.findUniqueOrThrow({ where: { id: a.partnerId } })
  const profile = await prisma.vipPartnerProfile.findUnique({ where: { partnerId: partner.id } })
  const c = ctx ?? (await notifyContext())
  const members = await prisma.membership.findMany({
    where: { status: 'ACTIVE', tier: { in: a.tiers as MembershipTier[] } },
    select: { userId: true, tier: true },
  })
  const offers = await prisma.vipPartnerOffer.findMany({ where: { partnerId: partner.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })
  const href = partnerHref(partner.slug)
  let inAppSent = 0
  let emailSent = 0
  let emailSkipped = 0
  for (const m of members) {
    const own = offers.map((o) => resolveOffer(o, m.tier)).find((o) => o?.mine)
    const headline = own?.mine ? `${valueHeadline(own.mine)} for your level` : null
    const recipient = await loadRecipient(m.userId)
    const res: NotifyResult = await notify({
      type: ANNOUNCE_TYPE,
      userId: m.userId,
      scope: a.again ? a.id : `first:${a.partnerId}`,
      ctx: c,
      recipient,
      inApp: { title: a.title, body: [a.body.split(/\n+/)[0]?.slice(0, 300), headline].filter(Boolean).join(' — ') || null, href },
      ...(a.sendEmail
        ? {
            email: () => ({
              subject: a.title,
              heading: partner.name,
              paragraphs: [...(profile?.tagline ? [profile.tagline] : []), ...a.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).slice(0, 4)],
              rows: headline ? [['Your level', headline] as [string, string]] : [],
              cta: { label: 'See the partner', href },
            }),
          }
        : {}),
    })
    if (res.inApp === 'sent') inAppSent += 1
    if (res.email === 'sent') emailSent += 1
    else if (a.sendEmail && res.email !== 'duplicate') emailSkipped += 1
  }
  return prisma.vipPartnerAnnouncement.update({
    where: { id: a.id },
    data: {
      status: 'DONE',
      recipients: members.length,
      inAppSent: { increment: inAppSent },
      emailSent: { increment: emailSent },
      emailSkipped,
      completedAt: new Date(),
    },
  })
}

// ─── Admin reorder ──────────────────────────────────────────────────────────

/** Set directory order (sortOrder = position) — creates draft-less profiles for points-only partners as needed. */
export async function reorderPartners(ids: string[]) {
  const known = new Set((await prisma.vipPartner.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((p) => p.id))
  const ops: Prisma.PrismaPromise<unknown>[] = ids
    .filter((id) => known.has(id))
    .map((partnerId, i) =>
      prisma.vipPartnerProfile.upsert({
        where: { partnerId },
        update: { sortOrder: i },
        // A points-only partner was already listed; keep it listed.
        create: { partnerId, sortOrder: i, published: true },
      }),
    )
  await prisma.$transaction(ops)
}
