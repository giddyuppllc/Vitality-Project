import { randomBytes } from 'node:crypto'
import { Prisma, type GiftCode } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'
import { grantStoreCreditTx } from '@/lib/store-credit'

/**
 * Gift codes on store credit.
 *
 * Admin-issued only: the owner creates a code (amount, optional recipient
 * email, optional expiry) in /admin/gift-codes. A signed-in shopper redeems it
 * in Account → Credits & Rewards and the amount becomes store credit (the
 * existing StoreCredit ledger, type GIFT_CODE). Single use and atomic: the
 * code is claimed with one conditional update in the same transaction that
 * adds the credit. There is no checkout that sells gift codes — selling one
 * would be an ordinary order paid by Zelle, after which the owner issues it.
 */

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const MAX_GIFT_CENTS = 100_000 // $1,000
export const MAX_BATCH = 50

export type GiftStatus = 'active' | 'redeemed' | 'void' | 'expired'
export const GIFT_STATUSES: GiftStatus[] = ['active', 'redeemed', 'void', 'expired']

export function generateGiftCode(): string {
  const chars = [...randomBytes(12)].map((b) => ALPHABET[b % ALPHABET.length]).join('')
  return `VP-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`
}

/** "vp xxxx-xxxx xxxx" → "VP-XXXX-XXXX-XXXX"; null when it can't be a code. */
export function normalizeGiftCode(raw: string | null | undefined): string | null {
  const c = (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const body = c.startsWith('VP') ? c.slice(2) : c
  if (!/^[A-Z0-9]{12}$/.test(body)) return null
  return `VP-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`
}

export function giftStatus(g: Pick<GiftCode, 'redeemedAt' | 'voidedAt' | 'expiresAt'>, now = new Date()): GiftStatus {
  if (g.redeemedAt) return 'redeemed'
  if (g.voidedAt) return 'void'
  if (g.expiresAt && g.expiresAt <= now) return 'expired'
  return 'active'
}

function statusWhere(s: GiftStatus | null | undefined, now = new Date()): Prisma.GiftCodeWhereInput {
  if (s === 'redeemed') return { redeemedAt: { not: null } }
  if (s === 'void') return { voidedAt: { not: null }, redeemedAt: null }
  if (s === 'expired') return { redeemedAt: null, voidedAt: null, expiresAt: { lte: now } }
  if (s === 'active') return { redeemedAt: null, voidedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
  return {}
}

export async function issueGiftCodes(args: {
  amountCents: number
  count?: number
  recipientEmail?: string | null
  note?: string | null
  expiresAt?: Date | null
  createdById: string | null
}): Promise<GiftCode[]> {
  const count = Math.min(MAX_BATCH, Math.max(1, args.count ?? 1))
  const out: GiftCode[] = []
  for (let i = 0; i < count; i++) {
    for (let attempt = 0; ; attempt++) {
      try {
        out.push(
          await prisma.giftCode.create({
            data: {
              code: generateGiftCode(),
              amountCents: args.amountCents,
              recipientEmail: args.recipientEmail?.trim().toLowerCase() || null,
              note: args.note?.trim() || null,
              expiresAt: args.expiresAt ?? null,
              createdById: args.createdById,
            },
          }),
        )
        break
      } catch (e) {
        if (attempt < 4 && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue
        throw e
      }
    }
  }
  return out
}

/** Void an unused code. False when it was already redeemed or voided. */
export async function voidGiftCode(id: string, adminId: string | null): Promise<boolean> {
  const r = await prisma.giftCode.updateMany({
    where: { id, redeemedAt: null, voidedAt: null },
    data: { voidedAt: new Date(), voidedById: adminId },
  })
  return r.count === 1
}

export type RedeemResult =
  | { ok: true; amountCents: number; balanceCents: number; code: string }
  | { ok: false; error: string }

/** Turn a code into store credit for this user. Exactly once per code. */
export async function redeemGiftCode(user: { id: string; email: string }, raw: string): Promise<RedeemResult> {
  const code = normalizeGiftCode(raw)
  if (!code) return { ok: false, error: 'That doesn’t look like a gift code. Codes look like VP-XXXX-XXXX-XXXX.' }
  const now = new Date()
  const email = user.email.toLowerCase()

  const result = await prisma.$transaction(async (tx) => {
    const claim = await tx.giftCode.updateMany({
      where: {
        code,
        redeemedAt: null,
        voidedAt: null,
        AND: [
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          { OR: [{ recipientEmail: null }, { recipientEmail: email }] },
        ],
      },
      data: { redeemedAt: now, redeemedByUserId: user.id },
    })
    if (claim.count !== 1) return null
    const g = await tx.giftCode.findUniqueOrThrow({ where: { code } })
    const balance = await grantStoreCreditTx(tx, {
      userId: user.id,
      amount: g.amountCents,
      type: 'GIFT_CODE',
      description: `Gift code ${code}`,
    })
    return { amountCents: g.amountCents, balanceCents: balance }
  })
  if (result) return { ok: true, code, ...result }

  // Why not — without saying whether a code exists for someone else.
  const g = await prisma.giftCode.findUnique({ where: { code } })
  if (!g) return { ok: false, error: 'That code wasn’t found. Check it and try again.' }
  if (g.redeemedAt) return { ok: false, error: g.redeemedByUserId === user.id ? 'You already redeemed this code.' : 'This code has already been used.' }
  if (g.voidedAt) return { ok: false, error: 'This code is no longer valid.' }
  if (g.expiresAt && g.expiresAt <= now) return { ok: false, error: 'This code has expired.' }
  return { ok: false, error: 'This code was issued to a different email address. Sign in with that address to redeem it.' }
}

export const GIFT_PAGE_SIZE = 100

export async function giftCounts() {
  const now = new Date()
  const [total, active, redeemed, voided, expired, activeSum, redeemedSum] = await Promise.all([
    prisma.giftCode.count(),
    prisma.giftCode.count({ where: statusWhere('active', now) }),
    prisma.giftCode.count({ where: statusWhere('redeemed', now) }),
    prisma.giftCode.count({ where: statusWhere('void', now) }),
    prisma.giftCode.count({ where: statusWhere('expired', now) }),
    prisma.giftCode.aggregate({ where: statusWhere('active', now), _sum: { amountCents: true } }),
    prisma.giftCode.aggregate({ where: statusWhere('redeemed', now), _sum: { amountCents: true } }),
  ])
  return {
    total,
    active,
    redeemed,
    void: voided,
    expired,
    outstandingCents: activeSum._sum.amountCents ?? 0,
    redeemedCents: redeemedSum._sum.amountCents ?? 0,
  }
}

export function parseGiftStatus(raw: unknown): GiftStatus | null {
  return GIFT_STATUSES.includes(raw as GiftStatus) ? (raw as GiftStatus) : null
}

function listWhere(f: { status?: GiftStatus | null; q?: string | null }): Prisma.GiftCodeWhereInput {
  const where: Prisma.GiftCodeWhereInput = statusWhere(f.status)
  const q = f.q?.trim()
  if (q) {
    const and: Prisma.GiftCodeWhereInput = {
      OR: [
        { code: { contains: q.toUpperCase() } },
        { recipientEmail: { contains: q.toLowerCase() } },
        { note: { contains: q, mode: 'insensitive' } },
      ],
    }
    return { AND: [where, and] }
  }
  return where
}

async function withRedeemers(rows: GiftCode[]) {
  const ids = [...new Set(rows.map((r) => r.redeemedByUserId).filter((x): x is string => !!x))]
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }) : []
  const m = new Map(users.map((u) => [u.id, u.email]))
  return rows.map((r) => ({ ...r, status: giftStatus(r), redeemedByEmail: r.redeemedByUserId ? (m.get(r.redeemedByUserId) ?? null) : null }))
}

export async function listGiftCodes(f: { status?: GiftStatus | null; q?: string | null; page?: number }) {
  const where = listWhere(f)
  const page = Math.max(1, f.page ?? 1)
  const [rows, matching] = await Promise.all([
    prisma.giftCode.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * GIFT_PAGE_SIZE, take: GIFT_PAGE_SIZE }),
    prisma.giftCode.count({ where }),
  ])
  return { rows: await withRedeemers(rows), matching, page, pages: Math.max(1, Math.ceil(matching / GIFT_PAGE_SIZE)) }
}

export async function giftCodesCsv(f: { status?: GiftStatus | null; q?: string | null }) {
  const rows = await withRedeemers(await prisma.giftCode.findMany({ where: listWhere(f), orderBy: { createdAt: 'desc' }, take: 50_000 }))
  return toCsv(
    rows.map((r) => ({
      code: r.code,
      amount: (r.amountCents / 100).toFixed(2),
      status: r.status,
      recipient_email: r.recipientEmail ?? '',
      note: r.note ?? '',
      created: r.createdAt.toISOString(),
      expires: r.expiresAt?.toISOString() ?? '',
      redeemed_at: r.redeemedAt?.toISOString() ?? '',
      redeemed_by: r.redeemedByEmail ?? '',
      voided_at: r.voidedAt?.toISOString() ?? '',
    })),
    ['code', 'amount', 'status', 'recipient_email', 'note', 'created', 'expires', 'redeemed_at', 'redeemed_by', 'voided_at'],
  )
}
