import { recordStockMovement } from '@/lib/stock-ledger'
import type { ReturnReason, ReturnStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getSiteConfig } from '@/lib/site-settings'
import { notifyAdmin, notifyEmail } from '@/lib/notify'
import { adminAlertEmail, adminMessage } from '@/lib/email-templates'
import { syncProductInventory } from '@/lib/product-stock'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { logAudit } from '@/lib/audit'

/**
 * Return requests (RMA).
 *
 * Off unless the owner switches it on (Settings → Fulfillment): the published
 * policy is all sales final, so by default nothing here is offered to
 * customers. When on:
 *
 *   customer  REQUESTED  (paid order, within the return window, one open request)
 *   owner     REQUESTED → APPROVED | REJECTED
 *             APPROVED  → RECEIVED (optionally restock) | REJECTED | CLOSED
 *             RECEIVED  → REFUNDED (only once a refund is recorded on the order,
 *                         through the order's existing refund action) | CLOSED
 *             REFUNDED  → CLOSED
 *
 * No money moves here — there is one refund path, /api/admin/orders/[id]/refund.
 */

export const RETURN_REASONS: Record<ReturnReason, string> = {
  DAMAGED: 'Arrived damaged',
  WRONG_ITEM: 'Wrong item sent',
  MISSING_ITEM: 'Item missing from the package',
  NOT_AS_DESCRIBED: 'Not as described',
  NO_LONGER_NEEDED: 'No longer needed',
  OTHER: 'Something else',
}

export const RETURN_STATUS_LABEL: Record<ReturnStatus, string> = {
  REQUESTED: 'Requested',
  APPROVED: 'Approved — send it back',
  REJECTED: 'Not approved',
  RECEIVED: 'Received',
  REFUNDED: 'Refunded',
  CLOSED: 'Closed',
}

const OPEN: ReturnStatus[] = ['REQUESTED', 'APPROVED', 'RECEIVED']
const SOLD = ['PAID', 'PARTIALLY_REFUNDED']
const DAY = 86_400_000

const isInvoice = (notes: string | null) => !!notes && (notes.startsWith('MEMBERSHIP:') || notes.startsWith('TRAINING:'))

export type ReturnOrder = {
  id: string
  createdAt: Date
  status: string
  paymentStatus: string
  notes: string | null
}

/** Can a return be requested on this order right now? (null = yes) */
export function returnBlocker(
  order: ReturnOrder,
  cfg: { returnsEnabled: boolean; returnWindowDays: number },
  openRequests: number,
  now = new Date(),
): string | null {
  if (!cfg.returnsEnabled) return 'Returns are not offered.'
  if (isInvoice(order.notes)) return 'This order is a membership or training invoice.'
  if (!SOLD.includes(order.paymentStatus)) return 'Only paid orders can be returned.'
  if (order.status === 'CANCELLED' || order.status === 'REFUNDED') return 'This order is cancelled or refunded.'
  if (now.getTime() - order.createdAt.getTime() > cfg.returnWindowDays * DAY) {
    return `Returns can be requested within ${cfg.returnWindowDays} days of the order.`
  }
  if (openRequests > 0) return 'There is already an open return request for this order.'
  return null
}

export async function openReturnCount(orderId: string) {
  return prisma.returnRequest.count({ where: { orderId, status: { in: OPEN } } })
}

export class ReturnError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

/** Customer creates a request. Validates ownership, window, items and quantities. */
export async function createReturnRequest(input: {
  userId: string
  orderId: string
  items: Array<{ orderItemId: string; quantity: number }>
  reason: ReturnReason
  note?: string | null
}) {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    select: { id: true, userId: true, email: true, orderNumber: true, createdAt: true, status: true, paymentStatus: true, notes: true, items: { select: { id: true, name: true, quantity: true } } },
  })
  if (!order || order.userId !== input.userId) throw new ReturnError('Order not found.', 404)
  const cfg = await getSiteConfig()
  const blocker = returnBlocker(order, cfg, await openReturnCount(order.id))
  if (blocker) throw new ReturnError(blocker, cfg.returnsEnabled ? 409 : 403)

  // Quantities: never more than bought, minus what earlier (non-rejected) requests already covered.
  const earlier = await prisma.returnRequestItem.findMany({
    where: { returnRequest: { orderId: order.id, status: { notIn: ['REJECTED'] } } },
    select: { orderItemId: true, quantity: true },
  })
  const used = new Map<string, number>()
  for (const e of earlier) used.set(e.orderItemId, (used.get(e.orderItemId) ?? 0) + e.quantity)

  const lines = new Map<string, number>()
  for (const it of input.items) lines.set(it.orderItemId, (lines.get(it.orderItemId) ?? 0) + it.quantity)
  if (lines.size === 0) throw new ReturnError('Choose at least one item to return.', 400)
  for (const [orderItemId, qty] of lines) {
    const line = order.items.find((i) => i.id === orderItemId)
    if (!line) throw new ReturnError('That item is not on this order.', 400)
    const left = line.quantity - (used.get(orderItemId) ?? 0)
    if (qty < 1 || qty > left) throw new ReturnError(`${line.name}: you can return up to ${Math.max(0, left)}.`, 400)
  }

  const created = await prisma.returnRequest.create({
    data: {
      orderId: order.id,
      userId: input.userId,
      email: order.email,
      reason: input.reason,
      note: input.note?.trim() || null,
      items: { create: [...lines].map(([orderItemId, quantity]) => ({ orderItemId, quantity })) },
    },
    include: { items: true },
  })

  const summary = [...lines].map(([id, q]) => `${q} × ${order.items.find((i) => i.id === id)?.name ?? 'item'}`).join(', ')
  void notifyAdmin({
    key: 'admin.return_requested',
    dedupeKey: created.id,
    inapp: {
      type: 'ORDER_REFUND_REQUEST',
      title: `Return requested on #${order.orderNumber}`,
      body: `${RETURN_REASONS[input.reason]} — ${summary}`.slice(0, 300),
      link: `/admin/returns/${created.id}`,
      entityType: 'ReturnRequest',
      entityId: created.id,
    },
    email: () =>
      adminAlertEmail({
        subject: `[Return] #${order.orderNumber} — ${RETURN_REASONS[input.reason]}`,
        heading: `A return was requested on order #${order.orderNumber}`,
        intro: input.note?.trim() ? input.note.trim().slice(0, 600) : 'No note from the customer.',
        rows: [
          ['Order', `#${order.orderNumber}`],
          ['Reason', RETURN_REASONS[input.reason]],
          ['Items', summary],
          ['Customer', order.email],
        ],
        linkPath: `/admin/returns/${created.id}`,
        linkLabel: 'Review the return',
      }),
  })
  return created
}

export type ReturnAction = 'approve' | 'reject' | 'receive' | 'refunded' | 'close'

const NEXT: Record<ReturnAction, { from: ReturnStatus[]; to: ReturnStatus }> = {
  approve: { from: ['REQUESTED'], to: 'APPROVED' },
  reject: { from: ['REQUESTED', 'APPROVED'], to: 'REJECTED' },
  receive: { from: ['APPROVED'], to: 'RECEIVED' },
  refunded: { from: ['RECEIVED', 'APPROVED'], to: 'REFUNDED' },
  close: { from: ['APPROVED', 'RECEIVED', 'REFUNDED'], to: 'CLOSED' },
}

/** Owner moves a request along. Emails the customer on approve / reject / receive. */
export async function actOnReturn(
  id: string,
  action: ReturnAction,
  admin: { id: string; email: string | null },
  opts: { adminNote?: string | null; restock?: boolean } = {},
) {
  const rr = await prisma.returnRequest.findUnique({ where: { id }, include: { items: true } })
  if (!rr) throw new ReturnError('Return request not found.', 404)
  const step = NEXT[action]
  if (!step.from.includes(rr.status)) {
    throw new ReturnError(`A ${RETURN_STATUS_LABEL[rr.status].toLowerCase()} return can’t be moved to ${step.to.toLowerCase()}.`, 409)
  }
  const order = await prisma.order.findUnique({
    where: { id: rr.orderId },
    select: { id: true, orderNumber: true, email: true, userId: true, user: { select: { name: true } }, items: { select: { id: true, productId: true, variantId: true, name: true } } },
  })
  if (!order) throw new ReturnError('The order for this return no longer exists.', 404)

  if (action === 'refunded') {
    const refunds = await prisma.refund.count({ where: { orderId: rr.orderId, status: { not: 'FAILED' }, createdAt: { gte: rr.createdAt } } })
    if (!refunds) throw new ReturnError('Record the refund on the order first (Order → Issue Refund), then mark this return refunded.', 409)
  }

  const note = opts.adminNote === undefined ? undefined : opts.adminNote?.trim() || null
  // Claim the transition so two clicks can't both run it (and both email).
  const claimed = await prisma.returnRequest.updateMany({
    where: { id, status: rr.status },
    data: {
      status: step.to,
      ...(note !== undefined ? { adminNote: note } : {}),
      ...(action === 'approve' || action === 'reject' ? { decidedById: admin.id, decidedAt: new Date() } : {}),
      ...(action === 'receive' ? { receivedAt: new Date() } : {}),
    },
  })
  if (claimed.count !== 1) throw new ReturnError('This return was just updated by someone else — reload.', 409)

  let restockedUnits = 0
  if (action === 'receive' && opts.restock) restockedUnits = await restockReturn(id, order, admin)

  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: `return.${action}`,
    entityType: 'ReturnRequest',
    entityId: id,
    metadata: { orderId: rr.orderId, from: rr.status, to: step.to, restockedUnits, adminNote: note ?? undefined },
  })

  const name = order.user?.name || 'there'
  const adminNote = note ?? rr.adminNote
  const emailKey = action === 'approve' ? 'return.approved' : action === 'reject' ? 'return.rejected' : action === 'receive' ? 'return.received' : null
  if (emailKey) {
    void notifyEmail({
      key: emailKey,
      dedupeKey: id,
      to: rr.email,
      userId: rr.userId,
      content: () => returnEmail(emailKey, { orderNumber: order.orderNumber, name, adminNote }),
    })
  }
  return { status: step.to, restockedUnits }
}

/** Put the returned units back on the shelf, once per request. */
async function restockReturn(
  id: string,
  order: { id: string; orderNumber: string; items: Array<{ id: string; productId: string; variantId: string | null }> },
  admin: { id: string; email: string | null },
) {
  const orderItems = order.items
  const claim = await prisma.returnRequest.updateMany({ where: { id, restocked: false }, data: { restocked: true } })
  if (claim.count !== 1) return 0
  const items = await prisma.returnRequestItem.findMany({ where: { returnId: id } })
  let units = 0
  const touched = new Set<string>()
  for (const it of items) {
    const line = orderItems.find((o) => o.id === it.orderItemId)
    if (!line) continue
    if (line.variantId) {
      const r = await prisma.productVariant.updateMany({ where: { id: line.variantId }, data: { inventory: { increment: it.quantity } } })
      if (r.count) touched.add(line.productId)
      else continue
    } else {
      const r = await prisma.product.updateMany({ where: { id: line.productId }, data: { inventory: { increment: it.quantity } } })
      if (!r.count) continue
    }
    units += it.quantity
    // Stock ledger (lib/stock-ledger): every level change leaves a row.
    const level = line.variantId
      ? (await prisma.productVariant.findUnique({ where: { id: line.variantId }, select: { inventory: true } }))?.inventory ?? 0
      : (await prisma.product.findUnique({ where: { id: line.productId }, select: { inventory: true } }))?.inventory ?? 0
    await recordStockMovement({
      productId: line.productId,
      variantId: line.variantId,
      delta: it.quantity,
      resultingLevel: level,
      reason: 'RETURN',
      note: `Return received for order #${order.orderNumber}`,
      actor: admin,
      orderId: order.id,
    }).catch((err) => console.error('[returns] stock ledger write failed:', err))
  }
  // Product stock is derived from its sizes (lib/product-stock.ts).
  for (const productId of touched) await syncProductInventory(productId)
  revalidateCatalog()
  return units
}

function returnEmail(key: 'return.approved' | 'return.rejected' | 'return.received', a: { orderNumber: string; name: string; adminNote: string | null }) {
  const note = a.adminNote ? `\n\nA note from us:\n${a.adminNote}` : ''
  if (key === 'return.approved') {
    return adminMessage({
      subject: `Your return for order #${a.orderNumber} is approved`,
      recipientName: a.name,
      body: `We’ve approved your return request for order #${a.orderNumber}.${note}\n\nIf you need the return address or have any questions, just reply to this email.`,
    })
  }
  if (key === 'return.rejected') {
    return adminMessage({
      subject: `About your return request for order #${a.orderNumber}`,
      recipientName: a.name,
      body: `We’ve reviewed your return request for order #${a.orderNumber} and aren’t able to approve it.${note}\n\nIf you have questions, just reply to this email.`,
    })
  }
  return adminMessage({
    subject: `We received your return for order #${a.orderNumber}`,
    recipientName: a.name,
    body: `Your returned items for order #${a.orderNumber} have arrived and we’re processing them now.${note}\n\nWe’ll be in touch about the next step.`,
  })
}
