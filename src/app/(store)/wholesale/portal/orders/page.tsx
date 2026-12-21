import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { WHOLESALE_INVOICE_NOTE, WHOLESALE_RUO_NOTICE, formatCents, getWholesaleAccess } from '@/lib/wholesale'
import { getSiteConfig } from '@/lib/site-settings'
import { BankTransferDetails } from '@/components/store/bank-transfer-details'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Wholesale orders',
  robots: { index: false, follow: false },
}

const statusVariant: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  PENDING: 'warning',
  PROCESSING: 'info',
  SHIPPED: 'info',
  DELIVERED: 'success',
  CANCELLED: 'danger',
  REFUNDED: 'danger',
}

const paymentLabel = (method: string | null, status: string) => {
  if (status === 'PAID') return 'Paid'
  if (status === 'UNPAID') return method === 'paylink' ? 'Awaiting pay link payment' : 'Awaiting Zelle payment'
  return status.replace('_', ' ').toLowerCase()
}

/** The signed-in buyer's WHOLESALE orders (any account status — it's their own history). */
export default async function WholesaleOrdersPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/auth/login?callbackUrl=/wholesale/portal/orders')
  const access = await getWholesaleAccess({ id: session.user.id, email: session.user.email })
  if (access.kind !== 'account' || access.account.userId !== session.user.id) redirect('/wholesale/portal')

  const orders = await prisma.order.findMany({
    where: { userId: session.user.id, salesChannel: 'WHOLESALE' },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true,
      orderNumber: true,
      createdAt: true,
      status: true,
      paymentStatus: true,
      paymentMethod: true,
      subtotal: true,
      total: true,
      trackingNumber: true,
      trackingUrl: true,
      items: { select: { id: true, name: true, quantity: true, price: true, total: true } },
    },
  })
  // ACH / wire (admin → Settings) for invoices still to pay; hidden when blank.
  const { bank } = await getSiteConfig()

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-brand-300/80 mb-2">Wholesale portal</p>
          <h1 className="text-3xl font-bold">Your wholesale orders</h1>
        </div>
        <Link href="/wholesale/portal" className="text-sm text-brand-400 hover:text-brand-300">
          ← Back to the portal
        </Link>
      </div>

      {orders.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center text-white/60">No wholesale orders yet.</div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <details key={o.id} className="glass rounded-2xl p-5 group">
              <summary className="flex flex-wrap items-center gap-x-6 gap-y-2 cursor-pointer list-none">
                <span className="font-mono font-medium">#{o.orderNumber}</span>
                <span className="text-sm text-white/50">{formatDate(o.createdAt)}</span>
                <Badge variant={statusVariant[o.status] ?? 'default'}>{o.status}</Badge>
                <span className="text-sm text-white/60">{paymentLabel(o.paymentMethod, o.paymentStatus)}</span>
                <span className="ml-auto font-mono font-semibold">{formatCents(o.subtotal)}</span>
              </summary>
              <div className="mt-4 pt-4 border-t border-white/10 space-y-3">
                <ul className="text-sm space-y-1">
                  {o.items.map((it) => (
                    <li key={it.id} className="flex justify-between gap-4">
                      <span className="text-white/70">
                        {it.name} × {it.quantity} <span className="text-white/40">@ {formatCents(it.price)}</span>
                      </span>
                      <span className="font-mono">{formatCents(it.total)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-white/40">Products total. {WHOLESALE_INVOICE_NOTE}</p>
                {o.paymentStatus === 'UNPAID' && o.status !== 'CANCELLED' && (
                  <BankTransferDetails bank={bank} orderNumber={o.orderNumber} />
                )}
                {o.trackingNumber && (
                  <p className="text-sm">
                    Tracking:{' '}
                    {o.trackingUrl && /^https?:\/\//i.test(o.trackingUrl) ? (
                      <a href={o.trackingUrl} target="_blank" rel="noopener noreferrer" className="text-brand-400 hover:text-brand-300 font-mono">
                        {o.trackingNumber}
                      </a>
                    ) : (
                      <span className="font-mono">{o.trackingNumber}</span>
                    )}
                  </p>
                )}
              </div>
            </details>
          ))}
        </div>
      )}
      <p className="mt-10 text-xs text-white/40 text-center">{WHOLESALE_RUO_NOTICE}</p>
    </div>
  )
}
