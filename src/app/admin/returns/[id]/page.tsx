import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatPrice } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { fmtDateTime } from '@/components/admin/list-kit'
import { RETURN_REASONS, RETURN_STATUS_LABEL, returnStatusVariant } from '@/lib/returns-admin'
import { ReturnActions } from '@/components/admin/return-actions'

export const dynamic = 'force-dynamic'

export default async function AdminReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const rr = await prisma.returnRequest.findUnique({ where: { id }, include: { items: true } })
  if (!rr) notFound()
  const [order, history, refunds] = await Promise.all([
    prisma.order.findUnique({
      where: { id: rr.orderId },
      select: { id: true, orderNumber: true, createdAt: true, total: true, paymentStatus: true, status: true, items: { select: { id: true, name: true, sku: true, price: true, quantity: true } } },
    }),
    prisma.auditLog.findMany({ where: { entityType: 'ReturnRequest', entityId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.refund.findMany({ where: { orderId: rr.orderId }, orderBy: { createdAt: 'desc' }, select: { id: true, amount: true, status: true, createdAt: true } }),
  ])
  const lines = rr.items.map((it) => ({ ...it, line: order?.items.find((o) => o.id === it.orderItemId) }))
  const value = lines.reduce((s, l) => s + (l.line ? l.line.price * l.quantity : 0), 0)

  return (
    <div>
      <Link href="/admin/returns" className="inline-flex items-center gap-2 text-sm text-white/50 hover:text-white mb-4 transition-colors">
        <ArrowLeft className="w-4 h-4" /> Returns
      </Link>
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <h1 className="text-2xl font-bold">Return for {order ? <span className="font-mono">#{order.orderNumber}</span> : 'a deleted order'}</h1>
        <Badge variant={returnStatusVariant(rr.status)}>{RETURN_STATUS_LABEL[rr.status]}</Badge>
        {rr.restocked ? <Badge variant="success">Restocked</Badge> : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <section className="glass rounded-2xl p-6">
            <h2 className="font-semibold mb-4">Items to return</h2>
            <ul className="divide-y divide-white/5">
              {lines.map((l) => (
                <li key={l.id} className="flex justify-between gap-4 py-3 text-sm">
                  <span>
                    {l.line?.name ?? 'Item no longer on the order'}
                    {l.line?.sku ? <span className="text-white/35 text-xs ml-2">SKU {l.line.sku}</span> : null}
                  </span>
                  <span className="tabular-nums text-white/70">
                    {l.quantity} of {l.line?.quantity ?? '—'}
                    {l.line ? <span className="text-white/40"> · {formatPrice(l.line.price * l.quantity)}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-white/40 mt-3">Value of the returned lines at the price paid: {formatPrice(value)} (before order discounts and shipping).</p>
          </section>

          <section className="glass rounded-2xl p-6">
            <h2 className="font-semibold mb-3">Customer&apos;s reason</h2>
            <p className="text-sm font-medium">{RETURN_REASONS[rr.reason]}</p>
            {rr.note ? <p className="text-sm text-white/70 mt-2 whitespace-pre-wrap wrap-break-word">{rr.note}</p> : <p className="text-sm text-white/35 mt-2">No note.</p>}
          </section>

          <section className="glass rounded-2xl p-6">
            <h2 className="font-semibold mb-4">Next step</h2>
            <ReturnActions id={rr.id} status={rr.status} adminNote={rr.adminNote} />
          </section>
        </div>

        <div className="space-y-6">
          <section className="glass rounded-2xl p-6 text-sm space-y-2">
            <h2 className="font-semibold mb-2">Request</h2>
            <p><span className="text-white/45">From</span> {rr.email}</p>
            <p><span className="text-white/45">Requested</span> {fmtDateTime(rr.createdAt)}</p>
            {rr.decidedAt ? <p><span className="text-white/45">Decided</span> {fmtDateTime(rr.decidedAt)}</p> : null}
            {rr.receivedAt ? <p><span className="text-white/45">Received</span> {fmtDateTime(rr.receivedAt)}</p> : null}
          </section>

          {order ? (
            <section className="glass rounded-2xl p-6 text-sm">
              <h2 className="font-semibold mb-2">Order</h2>
              <Link href={`/admin/orders/${order.id}`} className="font-mono text-brand-400 hover:text-brand-300">#{order.orderNumber}</Link>
              <p className="text-white/50 mt-1">{fmtDateTime(order.createdAt)} · {formatPrice(order.total)} · {order.paymentStatus.replace('_', ' ').toLowerCase()}</p>
              <div className="border-t border-white/5 mt-4 pt-4">
                <p className="text-white/60 text-xs mb-2">Refunds are issued from the order (one refund path, with its own email to the customer).</p>
                <Link href={`/admin/orders/${order.id}#refund`} className="inline-flex items-center gap-2 text-amber-300 hover:text-amber-200">
                  <RotateCcw className="w-4 h-4" /> Issue a refund on the order
                </Link>
                {refunds.length ? (
                  <ul className="mt-3 space-y-1 text-xs text-white/60">
                    {refunds.map((r) => (
                      <li key={r.id}>{fmtDateTime(r.createdAt)} · {formatPrice(r.amount)} · {r.status.toLowerCase()}</li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-xs text-white/35">No refunds recorded on this order.</p>}
              </div>
            </section>
          ) : null}

          <section className="glass rounded-2xl p-6">
            <h2 className="font-semibold mb-3">History</h2>
            {history.length === 0 ? (
              <p className="text-sm text-white/35">No actions yet.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {history.map((h) => (
                  <li key={h.id}>
                    <span className="text-white/80">{h.action.replace('return.', '')}</span>
                    <span className="text-white/35"> · {fmtDateTime(h.createdAt)}{h.userEmail ? ` · ${h.userEmail}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
