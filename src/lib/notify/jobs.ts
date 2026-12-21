import { prisma } from '@/lib/prisma'
import { adminAlertEmail, backInStock, lowStockAlert, reviewRequest } from '@/lib/email-templates'
import { notifyAdmin, notifyEmail } from './index'
import { DEFAULT_LOW_STOCK_THRESHOLD, getSiteConfig, ownerAlertEmail } from '@/lib/site-settings'
import { lowStockLevel } from '@/lib/stock-ledger'
import { runRestockAlerts } from '@/lib/restock-signup'

/**
 * Scheduled store notifications, run by /api/cron/store-notifications.
 * Every job is safe to run as often as you like: each notice is keyed on its
 * event in NotificationLog, so re-runs never send twice.
 */

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global').replace(/\/$/, '')
const DAY = 86400e3

/** Admin setting: days a paid order may sit unshipped before the owner is told. */
export const STUCK_DAYS_SETTING = 'notify.stuckOrderDays'
const STUCK_DAYS_DEFAULT = 3
/** Ignore orders older than this — the job is for live problems, not history. */
const LOOKBACK_DAYS = 45
/** @deprecated default only — the live level is Settings → Storefront (getSiteConfig().lowStockThreshold). */
export const LOW_STOCK_THRESHOLD = DEFAULT_LOW_STOCK_THRESHOLD
const STOCK_STATE_PREFIX = 'stock_state_'

const isInvoiceNote = (notes: string | null) => !!notes && (notes.startsWith('MEMBERSHIP:') || notes.startsWith('TRAINING:'))
const money = (c: number) => `$${(c / 100).toFixed(2)}`
const ymd = (d: Date) => d.toISOString().slice(0, 10)

async function stuckDays(): Promise<number> {
  const row = await prisma.siteSetting.findUnique({ where: { key: STUCK_DAYS_SETTING } })
  const n = row ? Number.parseInt(row.value, 10) : NaN
  return Number.isFinite(n) && n > 0 ? n : STUCK_DAYS_DEFAULT
}

/** Paid orders not shipped after N days → owner alert, once per order. */
export async function notifyStuckOrders(now = new Date()) {
  const days = await stuckDays()
  const orders = await prisma.order.findMany({
    where: {
      paymentStatus: 'PAID',
      status: { in: ['PENDING', 'PROCESSING'] },
      createdAt: { lte: new Date(now.getTime() - days * DAY), gte: new Date(now.getTime() - LOOKBACK_DAYS * DAY) },
    },
    select: { id: true, orderNumber: true, email: true, total: true, createdAt: true, notes: true, salesChannel: true },
    orderBy: { createdAt: 'asc' },
    take: 100,
  })
  let alerted = 0
  for (const o of orders) {
    if (isInvoiceNote(o.notes)) continue
    const age = Math.floor((now.getTime() - o.createdAt.getTime()) / DAY)
    const r = await notifyAdmin({
      key: 'admin.order_stuck',
      dedupeKey: o.id,
      inapp: {
        type: 'ORDER_STUCK',
        title: `#${o.orderNumber} paid but not shipped (${age} days)`,
        body: `${o.salesChannel === 'WHOLESALE' ? 'Wholesale · ' : ''}${money(o.total)} · ${o.email}. Ship it or update the status.`,
        link: `/admin/orders/${o.id}`,
        entityType: 'Order',
        entityId: o.id,
      },
      email: () =>
        adminAlertEmail({
          subject: `[stuck] #${o.orderNumber} paid ${age} days ago, not shipped`,
          heading: `Order #${o.orderNumber} hasn't shipped`,
          intro: `This order is paid and was placed ${age} days ago, but it is still not marked shipped.`,
          rows: [
            ['Customer', o.email],
            ['Total', money(o.total)],
            ['Placed', ymd(o.createdAt)],
            ['Channel', o.salesChannel === 'WHOLESALE' ? 'Wholesale' : null],
          ],
          linkPath: `/admin/orders/${o.id}`,
        }),
    })
    if (r.inapp === 'sent' || r.email === 'sent') alerted += 1
  }
  return { examined: orders.length, alerted, thresholdDays: days }
}

/** Pay-link orders still unpaid after 24h → owner alert, once per order. */
export async function notifyPendingPaylinks(now = new Date()) {
  const orders = await prisma.order.findMany({
    where: {
      paymentMethod: 'paylink',
      paymentStatus: 'UNPAID',
      status: 'PENDING',
      createdAt: { lte: new Date(now.getTime() - DAY), gte: new Date(now.getTime() - LOOKBACK_DAYS * DAY) },
    },
    select: { id: true, orderNumber: true, email: true, total: true, createdAt: true },
    take: 100,
  })
  let alerted = 0
  for (const o of orders) {
    const hours = Math.floor((now.getTime() - o.createdAt.getTime()) / 3600e3)
    const r = await notifyAdmin({
      key: 'admin.paylink_pending',
      dedupeKey: o.id,
      inapp: {
        type: 'PAYLINK_REQUESTED',
        title: `Pay link order #${o.orderNumber} still unpaid (${hours}h)`,
        body: `${money(o.total)} · ${o.email}. Has the pay link been sent? Resend it, or mark paid if it cleared.`,
        link: `/admin/orders/${o.id}`,
        entityType: 'Order',
        entityId: o.id,
      },
      email: () =>
        adminAlertEmail({
          subject: `[Pay link] #${o.orderNumber} still unpaid after 24h`,
          heading: `Pay link order #${o.orderNumber} is still unpaid`,
          intro: `The buyer asked to pay by link ${hours} hours ago. Check the link was sent, or mark the order paid if it cleared.`,
          rows: [
            ['Buyer', o.email],
            ['Products total', money(o.total)],
          ],
          linkPath: `/admin/orders/${o.id}`,
        }),
    })
    if (r.inapp === 'sent' || r.email === 'sent') alerted += 1
  }
  return { examined: orders.length, alerted }
}

type StockRow = { productId: string; name: string; slug: string; sku: string | null; inventory: number }

async function activeProductsWithStock() {
  return prisma.product.findMany({
    where: { status: 'ACTIVE', NOT: { slug: { startsWith: 'vitality-' } } },
    select: {
      id: true,
      name: true,
      slug: true,
      sku: true,
      inventory: true,
      lowStockThreshold: true,
      variants: { select: { id: true, name: true, sku: true, inventory: true } },
    },
  })
}

/**
 * Daily low-stock digest (email, once per day) + sold-out alerts (bell, once
 * per sell-out) + back-in-stock emails to everyone who wishlisted a product
 * that was sold out and is available again, + the one-off emails shoppers
 * asked for on a sold-out size (lib/restock-signup.ts runRestockAlerts).
 *
 * Sell-out state is remembered per product in SiteSetting stock_state_<id>
 * ("OUT:<iso>" / "IN:<iso>"); the OUT timestamp names the sell-out, so each
 * one alerts once and each restock emails each wishlister once.
 */
export async function runStockNotifications(now = new Date()) {
  const threshold = (await getSiteConfig()).lowStockThreshold
  const products = await activeProductsWithStock()
  const low: StockRow[] = []
  let soldOutAlerts = 0
  let restocked = 0
  let backInStockEmails = 0

  const states = new Map(
    (
      await prisma.siteSetting.findMany({
        where: { key: { in: products.map((p) => `${STOCK_STATE_PREFIX}${p.id}`) } },
      })
    ).map((s) => [s.key, s.value]),
  )

  for (const p of products) {
    const units = p.variants.length ? p.variants : [{ id: p.id, name: '', sku: p.sku, inventory: p.inventory }]
    for (const u of units) {
      if (u.inventory <= lowStockLevel(p, threshold)) {
        low.push({ productId: p.id, name: u.name ? `${p.name} (${u.name})` : p.name, slug: p.slug, sku: u.sku, inventory: Math.max(0, u.inventory) })
      }
    }
    const inStock = units.some((u) => u.inventory > 0)
    const key = `${STOCK_STATE_PREFIX}${p.id}`
    const prev = states.get(key) ?? null

    if (!inStock) {
      if (prev?.startsWith('OUT:')) continue
      const since = now.toISOString()
      await prisma.siteSetting.upsert({ where: { key }, create: { key, value: `OUT:${since}` }, update: { value: `OUT:${since}` } })
      const r = await notifyAdmin({
        key: 'admin.out_of_stock',
        dedupeKey: `${p.id}:${since}`,
        inapp: {
          type: 'OUT_OF_STOCK',
          title: `Sold out: ${p.name}`,
          body: 'Every size is at 0. Customers can no longer buy it from stock.',
          link: `/admin/products/${p.id}/edit`,
          entityType: 'Product',
          entityId: p.id,
        },
      })
      if (r.inapp === 'sent') soldOutAlerts += 1
      continue
    }

    // In stock now.
    if (prev?.startsWith('OUT:')) {
      const since = prev.slice(4)
      restocked += 1
      const wishers = await prisma.wishlistItem.findMany({
        where: { productId: p.id },
        select: { userId: true, user: { select: { email: true, name: true } } },
      })
      const url = `${APP_URL}/products/${p.slug}`
      for (const w of wishers) {
        const r = await notifyEmail({
          key: 'stock.back_in_stock',
          dedupeKey: `${p.id}:${since}:${w.userId}`,
          to: w.user.email,
          userId: w.userId,
          content: () => backInStock({ name: w.user.name?.split(' ')[0] || 'there', productName: p.name, productUrl: url }),
        })
        if (r.outcome === 'sent') backInStockEmails += 1
      }
    }
    if (!prev?.startsWith('IN:')) {
      const v = `IN:${now.toISOString()}`
      await prisma.siteSetting.upsert({ where: { key }, create: { key, value: v }, update: { value: v } })
    }
  }

  let digest: string = 'none'
  if (low.length) {
    low.sort((a, b) => a.inventory - b.inventory)
    const r = await notifyAdmin({
      key: 'admin.low_stock',
      dedupeKey: `digest:${ymd(now)}`,
      email: async () =>
        lowStockAlert({
          adminEmail: (await ownerAlertEmail()) ?? '',
          products: low.map((l) => ({ name: l.name, sku: l.sku, inventory: l.inventory })),
        }),
    })
    digest = r.email
  }

  // "Email me when it's back" requests on sizes that have stock again —
  // once per request (lib/restock-signup.ts).
  const restockAlerts = await runRestockAlerts(now)

  return { products: products.length, lowSkus: low.length, digest, soldOutAlerts, restocked, backInStockEmails, restockAlerts: restockAlerts.sent }
}

/**
 * Review request: 7 days after delivery (or 14 after shipping, when delivery
 * is never recorded), for signed-in retail customers who haven't reviewed
 * everything in the order. Marketing — respects the customer's opt-out.
 */
export async function sendReviewRequests(now = new Date()) {
  const orders = await prisma.order.findMany({
    where: {
      userId: { not: null },
      paymentStatus: 'PAID',
      salesChannel: { not: 'WHOLESALE' },
      updatedAt: { gte: new Date(now.getTime() - LOOKBACK_DAYS * DAY) },
      OR: [
        { status: 'DELIVERED', updatedAt: { lte: new Date(now.getTime() - 7 * DAY) } },
        { status: 'SHIPPED', updatedAt: { lte: new Date(now.getTime() - 14 * DAY) } },
      ],
    },
    select: {
      id: true,
      orderNumber: true,
      email: true,
      notes: true,
      userId: true,
      user: { select: { name: true } },
      items: { select: { productId: true, product: { select: { name: true, slug: true, status: true } } } },
    },
    take: 200,
  })
  let sent = 0
  for (const o of orders) {
    if (!o.userId || isInvoiceNote(o.notes)) continue
    const productIds = [...new Set(o.items.map((i) => i.productId))]
    const reviewed = new Set(
      (await prisma.review.findMany({ where: { userId: o.userId, productId: { in: productIds } }, select: { productId: true } })).map(
        (r) => r.productId,
      ),
    )
    const toReview = o.items
      .filter((i) => i.product.status === 'ACTIVE' && !i.product.slug.startsWith('vitality-') && !reviewed.has(i.productId))
      .filter((i, idx, arr) => arr.findIndex((x) => x.productId === i.productId) === idx)
    if (!toReview.length) continue
    const r = await notifyEmail({
      key: 'review.request',
      dedupeKey: o.id,
      to: o.email,
      userId: o.userId,
      content: () =>
        reviewRequest({
          name: o.user?.name?.split(' ')[0] || 'there',
          orderNumber: o.orderNumber,
          products: toReview.map((i) => ({ name: i.product.name, url: `${APP_URL}/products/${i.product.slug}` })),
        }),
    })
    if (r.outcome === 'sent') sent += 1
  }
  return { examined: orders.length, sent }
}

export async function runStoreNotificationJobs(now = new Date()) {
  // Each job independently — one failing must not stop the others.
  const safe = async <T,>(name: string, fn: () => Promise<T>) => {
    try {
      return await fn()
    } catch (err) {
      console.error(`[store-notifications] ${name} failed:`, err)
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }
  return {
    ok: true as const,
    stuck: await safe('stuck', () => notifyStuckOrders(now)),
    paylinks: await safe('paylinks', () => notifyPendingPaylinks(now)),
    stock: await safe('stock', () => runStockNotifications(now)),
    reviews: await safe('reviews', () => sendReviewRequests(now)),
  }
}
