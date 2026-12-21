import { randomBytes } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { notifyEmail } from '@/lib/notify'
import { restockAlert } from '@/lib/email-templates'

/**
 * "Email me when it's back" on a sold-out size (RestockSignup).
 *
 * One row per email per size (targetId = the size id, or the product id for a
 * product sold without sizes). Asking again after being emailed, or after
 * cancelling, re-arms the same row with a new request time and a new cancel
 * token. runRestockAlerts (called from the daily stock job) emails each
 * pending row once when its size has stock again, then stamps notifiedAt.
 */

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global').replace(/\/$/, '')

export type SignupOutcome =
  | { ok: true; status: 'created' | 'already' }
  | { ok: false; status: number; error: string }

export const newToken = () => randomBytes(24).toString('base64url')

export async function signUpForRestock(args: {
  productId: string
  variantId?: string | null
  email: string
  userId?: string | null
}): Promise<SignupOutcome> {
  const email = args.email.trim().toLowerCase()
  const product = await prisma.product.findFirst({
    where: { id: args.productId, status: 'ACTIVE' },
    select: { id: true, inventory: true, variants: { select: { id: true, inventory: true } } },
  })
  if (!product) return { ok: false, status: 404, error: 'This product is not available.' }
  const variantId = args.variantId || null
  let level: number
  if (variantId) {
    const v = product.variants.find((x) => x.id === variantId)
    if (!v) return { ok: false, status: 404, error: 'That size is not available.' }
    level = v.inventory
  } else {
    if (product.variants.length > 0) return { ok: false, status: 400, error: 'Pick a size first.' }
    level = product.inventory
  }
  if (level > 0) return { ok: false, status: 409, error: 'Good news — this is in stock now.' }

  const targetId = variantId ?? product.id
  const existing = await prisma.restockSignup.findUnique({ where: { email_targetId: { email, targetId } } })
  if (existing && !existing.notifiedAt && !existing.cancelledAt) {
    if (args.userId && !existing.userId) await prisma.restockSignup.update({ where: { id: existing.id }, data: { userId: args.userId } })
    return { ok: true, status: 'already' }
  }
  if (existing) {
    await prisma.restockSignup.update({
      where: { id: existing.id },
      data: { requestedAt: new Date(), notifiedAt: null, cancelledAt: null, token: newToken(), userId: args.userId ?? existing.userId },
    })
    return { ok: true, status: 'created' }
  }
  try {
    await prisma.restockSignup.create({
      data: { productId: product.id, variantId, targetId, email, userId: args.userId ?? null, token: newToken() },
    })
  } catch (err) {
    // Two clicks at once: the unique (email, targetId) let one through.
    if ((err as { code?: string }).code === 'P2002') return { ok: true, status: 'already' }
    throw err
  }
  return { ok: true, status: 'created' }
}

/** The sizes this signed-in shopper is waiting on, for one product. */
export async function pendingTargetsFor(userId: string, email: string | null | undefined, productId: string): Promise<string[]> {
  const rows = await prisma.restockSignup.findMany({
    where: {
      productId,
      notifiedAt: null,
      cancelledAt: null,
      OR: [{ userId }, ...(email ? [{ email: email.toLowerCase() }] : [])],
    },
    select: { targetId: true },
  })
  return [...new Set(rows.map((r) => r.targetId))]
}

/** Cancel one request from the link in its email. Returns what was cancelled, or null. */
export async function cancelRestockSignup(token: string) {
  if (!token || token.length > 100) return null
  const row = await prisma.restockSignup.findUnique({ where: { token } })
  if (!row) return null
  if (!row.cancelledAt && !row.notifiedAt) {
    await prisma.restockSignup.update({ where: { id: row.id }, data: { cancelledAt: new Date() } })
  }
  return row
}

/**
 * Email every pending request whose size has stock again — exactly once per
 * request. The NotificationLog key (id + request time) makes a re-run or a
 * concurrent run a duplicate rather than a second email; notifiedAt is
 * stamped once the send is settled. A FAILED send stays pending and is
 * retried by the next run (the notify engine caps retries). While the owner
 * has the email switched off, requests stay pending.
 */
export async function runRestockAlerts(now = new Date()) {
  const pending = await prisma.restockSignup.findMany({
    where: { notifiedAt: null, cancelledAt: null },
    orderBy: { requestedAt: 'asc' },
    take: 2000,
  })
  if (pending.length === 0) return { checked: 0, sent: 0 }
  const products = await prisma.product.findMany({
    where: { id: { in: [...new Set(pending.map((p) => p.productId))] }, status: 'ACTIVE' },
    select: { id: true, name: true, slug: true, inventory: true, variants: { select: { id: true, name: true, inventory: true } } },
  })
  const byId = new Map(products.map((p) => [p.id, p]))
  let sent = 0
  for (const s of pending) {
    const p = byId.get(s.productId)
    if (!p) continue // not on sale: keep waiting
    const size = s.variantId ? p.variants.find((v) => v.id === s.variantId) : null
    if (s.variantId && !size) continue // size deleted
    const level = size ? size.inventory : p.inventory
    if (level <= 0) continue
    const r = await notifyEmail({
      key: 'stock.restock_alert',
      dedupeKey: `${s.id}:${s.requestedAt.toISOString()}`,
      to: s.email,
      userId: s.userId,
      content: () =>
        restockAlert({
          productName: p.name,
          sizeName: size && size.name !== 'Standard' ? size.name : null,
          productUrl: `${APP_URL}/products/${p.slug}`,
          cancelUrl: `${APP_URL}/stock-alerts/cancel/${s.token}`,
        }),
    })
    if (r.outcome === 'sent') sent += 1
    if (r.outcome === 'sent' || r.outcome === 'duplicate' || r.outcome === 'no_recipient' || r.outcome === 'opted_out') {
      await prisma.restockSignup.updateMany({ where: { id: s.id, notifiedAt: null, requestedAt: s.requestedAt }, data: { notifiedAt: now } })
    }
  }
  return { checked: pending.length, sent }
}
