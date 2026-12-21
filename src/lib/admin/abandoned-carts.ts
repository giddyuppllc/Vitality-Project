import { prisma } from '@/lib/prisma'
import { toCsv } from '@/lib/csv'

/**
 * Abandoned carts for the owner (/admin/abandoned-carts).
 *
 * The storefront snapshots a signed-in (or email-known) shopper's cart to
 * `cart_abandonments` 30 s after every change (/api/cart/save), so one
 * shopper produces many rows. A cart here is the LATEST snapshot per shopper
 * (user id, else email), and is classed by what happened after it:
 *
 *   converted   an order was placed within GRACE of the snapshot — a normal
 *               purchase, not abandoned; excluded from the list and rate
 *   active      snapshot younger than GRACE — still shopping; excluded
 *   abandoned   no order within GRACE
 *   recovered   abandoned, then an order was placed later (within the
 *               recovery window)
 *
 * "Reminder sent" = the row's own flag, or an abandoned-cart email
 * (OutboundMessage subject "[abandoned-cart]…", written by the cron) sent to
 * that user after the snapshot.
 */
export const ABANDON_GRACE_MS = 60 * 60 * 1000
export const RECOVERY_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

export type CartLine = { name: string; quantity: number; productId: string | null; variantId: string | null }

export function parseCartLines(cartJson: string): CartLine[] {
  try {
    const raw = JSON.parse(cartJson)
    if (!Array.isArray(raw)) return []
    return raw
      .filter((i) => i && typeof i === 'object')
      .map((i) => ({
        name: typeof i.name === 'string' && i.name.trim() ? i.name.slice(0, 160) : 'Item',
        quantity: Math.max(1, Math.min(999, Number(i.quantity) || 1)),
        productId: typeof i.productId === 'string' ? i.productId : null,
        variantId: typeof i.variantId === 'string' ? i.variantId : null,
      }))
  } catch {
    return []
  }
}

export type AbandonedCart = {
  id: string
  userId: string | null
  email: string | null
  customerName: string | null
  lines: CartLine[]
  itemCount: number
  subtotal: number
  abandonedAt: Date
  reminderSent: boolean
  reminderAt: Date | null
  recovered: boolean
  recoveredOrder: { id: string; orderNumber: string; total: number; createdAt: Date } | null
}

export async function listAbandonedCarts(opts: { days?: number; now?: Date } = {}) {
  const now = opts.now ?? new Date()
  const days = Math.min(365, Math.max(1, opts.days ?? 30))
  const since = new Date(now.getTime() - days * 86_400_000)
  const cutoff = new Date(now.getTime() - ABANDON_GRACE_MS)

  const snaps = await prisma.cartAbandonment.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: 'desc' },
  })

  // Latest snapshot per shopper.
  const latest = new Map<string, (typeof snaps)[number]>()
  for (const s of snaps) {
    const key = s.userId ? `u:${s.userId}` : s.email ? `e:${s.email.toLowerCase()}` : null
    if (!key || latest.has(key)) continue
    latest.set(key, s)
  }
  const candidates = [...latest.values()].filter((s) => s.createdAt <= cutoff)

  const userIds = [...new Set(candidates.map((c) => c.userId).filter((x): x is string => !!x))]
  const emails = [...new Set(candidates.map((c) => c.email?.toLowerCase()).filter((x): x is string => !!x))]

  const [users, orders, reminders] = await Promise.all([
    userIds.length
      ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
      : [],
    userIds.length || emails.length
      ? prisma.order.findMany({
          where: {
            createdAt: { gte: since },
            status: { not: 'CANCELLED' },
            OR: [
              ...(userIds.length ? [{ userId: { in: userIds } }] : []),
              ...(emails.length ? [{ email: { in: emails, mode: 'insensitive' as const } }] : []),
            ],
          },
          select: { id: true, orderNumber: true, total: true, createdAt: true, userId: true, email: true },
          orderBy: { createdAt: 'asc' },
        })
      : [],
    userIds.length
      ? prisma.outboundMessage.findMany({
          where: { userId: { in: userIds }, subject: { startsWith: '[abandoned-cart]' }, createdAt: { gte: since } },
          select: { userId: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        })
      : [],
  ])
  const userMap = new Map(users.map((u) => [u.id, u]))

  const carts: AbandonedCart[] = []
  for (const s of candidates) {
    const email = s.email?.toLowerCase() ?? null
    const mine = orders.filter(
      (o) => o.createdAt >= s.createdAt && ((s.userId && o.userId === s.userId) || (email && o.email.toLowerCase() === email)),
    )
    const first = mine[0]
    // Bought within the grace period: an ordinary checkout, not abandoned.
    if (first && first.createdAt.getTime() - s.createdAt.getTime() <= ABANDON_GRACE_MS) continue
    const recoveredOrder =
      first && first.createdAt.getTime() - s.createdAt.getTime() <= RECOVERY_WINDOW_MS ? first : null
    const reminder = s.userId ? reminders.find((r) => r.userId === s.userId && r.createdAt >= s.createdAt) : undefined
    const lines = parseCartLines(s.cartJson)
    const u = s.userId ? userMap.get(s.userId) : undefined
    carts.push({
      id: s.id,
      userId: s.userId,
      email: email ?? u?.email ?? null,
      customerName: u?.name ?? null,
      lines,
      itemCount: lines.reduce((n, l) => n + l.quantity, 0),
      subtotal: s.subtotal,
      abandonedAt: s.createdAt,
      reminderSent: s.emailSent || !!reminder,
      reminderAt: s.emailedAt ?? reminder?.createdAt ?? null,
      recovered: s.recovered || !!recoveredOrder,
      recoveredOrder: recoveredOrder
        ? { id: recoveredOrder.id, orderNumber: recoveredOrder.orderNumber, total: recoveredOrder.total, createdAt: recoveredOrder.createdAt }
        : null,
    })
  }

  const recovered = carts.filter((c) => c.recovered)
  const stats = {
    days,
    abandoned: carts.length,
    abandonedValue: carts.reduce((s, c) => s + c.subtotal, 0),
    recovered: recovered.length,
    recoveredValue: recovered.reduce((s, c) => s + (c.recoveredOrder?.total ?? 0), 0),
    recoveryRate: carts.length ? recovered.length / carts.length : 0,
    remindersSent: carts.filter((c) => c.reminderSent).length,
    openValue: carts.filter((c) => !c.recovered).reduce((s, c) => s + c.subtotal, 0),
  }
  return { carts, stats }
}

export const ABANDONED_CSV_HEADERS = [
  'abandoned_at', 'email', 'name', 'items', 'item_count', 'cart_value_usd', 'reminder_sent', 'recovered', 'recovered_order', 'recovered_total_usd',
]

export function abandonedCartsCsv(carts: AbandonedCart[]) {
  return toCsv(
    carts.map((c) => ({
      abandoned_at: c.abandonedAt.toISOString(),
      email: c.email ?? '',
      name: c.customerName ?? '',
      items: c.lines.map((l) => `${l.quantity} x ${l.name}`).join('; '),
      item_count: c.itemCount,
      cart_value_usd: (c.subtotal / 100).toFixed(2),
      reminder_sent: c.reminderSent ? 'yes' : 'no',
      recovered: c.recovered ? 'yes' : 'no',
      recovered_order: c.recoveredOrder?.orderNumber ?? '',
      recovered_total_usd: c.recoveredOrder ? (c.recoveredOrder.total / 100).toFixed(2) : '',
    })),
    ABANDONED_CSV_HEADERS,
  )
}
