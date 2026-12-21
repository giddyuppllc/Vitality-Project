import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { formatPrice, formatDate } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Eye, Download, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react'
import { MarkPaidButton } from '@/components/admin/mark-paid-button'
import { OrderBulkBar } from '@/components/admin/order-bulk-bar'
import {
  ORDER_STATUSES, PAYMENT_STATUSES, isFiltered, nextSort, orderFilterParams, orderOrderBy, orderWhere, parseOrderFilters,
  type OrderSort,
} from '@/lib/admin/order-filters'

const PAGE_SIZE = 50

type Props = {
  searchParams: Promise<{ q?: string; status?: string; payment?: string; page?: string; channel?: string; from?: string; to?: string; sort?: string; dir?: string }>
}

// The list used to be the newest 100 orders with no search, filter or paging
// - anything older was unreachable from here and "N total" was really "100".
// Filters live in lib/admin/order-filters so the CSV export matches the list.
export default async function AdminOrdersPage({ searchParams }: Props) {
  const sp = await searchParams
  // Fulfilment staff see the same list without the payment action.
  const isOwner = (await getServerSession(authOptions))?.user?.role === 'ADMIN'
  const f = parseOrderFilters(sp)
  const { q, status, payment, channel } = f
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1)
  const where = orderWhere(f)

  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      include: {
        items: { take: 1 },
        user: { select: { name: true } },
      },
      orderBy: orderOrderBy(f),
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
    }),
  ])
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const pageHref = (n: number) => {
    const usp = new URLSearchParams(orderFilterParams(f))
    if (n > 1) usp.set('page', String(n))
    const qs = usp.toString()
    return `/admin/orders${qs ? `?${qs}` : ''}`
  }
  const filtered = isFiltered(f)
  // Column headers link to a sort; filters ride along, the page resets to 1.
  const sortHref = (col: OrderSort) => {
    const usp = new URLSearchParams({ ...orderFilterParams(f), ...nextSort(f, col) })
    return `/admin/orders?${usp.toString()}`
  }
  const SortTh = ({ col, label }: { col: OrderSort; label: string }) => {
    const on = f.sort === col
    const Icon = !on ? ArrowUpDown : f.dir === 'asc' ? ArrowUp : ArrowDown
    return (
      <th
        className="px-5 py-4 text-xs font-medium text-white/40 uppercase tracking-wider"
        aria-sort={on ? (f.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <Link href={sortHref(col)} className={`inline-flex items-center gap-1 hover:text-white transition-colors ${on ? 'text-white/80' : ''}`}>
          {label}
          <Icon className={`w-3 h-3 ${on ? 'text-brand-400' : 'opacity-40'}`} aria-hidden />
          <span className="sr-only">{on ? `sorted ${f.dir === 'asc' ? 'ascending' : 'descending'}, click to reverse` : 'click to sort'}</span>
        </Link>
      </th>
    )
  }
  const exportQs = new URLSearchParams(orderFilterParams(f)).toString()

  const statusVariant = (s: string) =>
    s === 'DELIVERED' ? 'success' :
    s === 'SHIPPED' ? 'info' :
    s === 'CANCELLED' ? 'danger' :
    s === 'PROCESSING' ? 'info' : 'warning'

  const paymentVariant = (s: string) =>
    s === 'PAID' ? 'success' : s === 'FAILED' ? 'danger' : 'warning'

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold">Orders</h1>
          <p className="text-white/40 mt-1">
            {total} {filtered ? 'matching' : 'total'}
            {totalPages > 1 && ` · page ${Math.min(page, totalPages)} of ${totalPages}`}
          </p>
        </div>
        <a
          href={`/api/admin/orders/export${exportQs ? `?${exportQs}` : ''}`}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 border border-white/10 text-sm text-white/70 hover:text-white transition-colors"
        >
          <Download className="w-4 h-4" /> {filtered ? 'Export filtered CSV' : 'Export CSV'}
        </a>
      </div>

      <form method="get" action="/admin/orders" className="glass rounded-xl flex flex-wrap items-center gap-2 px-4 py-3 mb-4">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Order #, email or customer name"
          aria-label="Search orders"
          className="flex-1 min-w-[12rem] bg-transparent text-sm text-white placeholder:text-white/30 outline-none"
        />
        <select
          name="status"
          defaultValue={status ?? ''}
          aria-label="Filter by order status"
          className="bg-dark-700 border border-white/10 rounded-lg text-sm px-2 py-1.5"
        >
          <option value="">All statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select
          name="payment"
          defaultValue={payment ?? ''}
          aria-label="Filter by payment status"
          className="bg-dark-700 border border-white/10 rounded-lg text-sm px-2 py-1.5"
        >
          <option value="">All payments</option>
          {PAYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>{s.replace('_', ' ')}</option>
          ))}
        </select>
        <select
          name="channel"
          defaultValue={channel ?? ''}
          aria-label="Filter by channel"
          className="bg-dark-700 border border-white/10 rounded-lg text-sm px-2 py-1.5"
        >
          <option value="">All channels</option>
          <option value="WHOLESALE">Wholesale</option>
        </select>
        <label className="flex items-center gap-1 text-xs text-white/40">
          From
          <input type="date" name="from" defaultValue={f.from} aria-label="Placed on or after" className="bg-dark-700 border border-white/10 rounded-lg text-sm px-2 py-1 text-white" />
        </label>
        <label className="flex items-center gap-1 text-xs text-white/40">
          To
          <input type="date" name="to" defaultValue={f.to} aria-label="Placed on or before" className="bg-dark-700 border border-white/10 rounded-lg text-sm px-2 py-1 text-white" />
        </label>
        {f.sort !== 'date' || f.dir === 'asc' ? (
          <>
            <input type="hidden" name="sort" value={f.sort} />
            <input type="hidden" name="dir" value={f.dir} />
          </>
        ) : null}
        <button type="submit" className="text-xs uppercase tracking-wider text-brand-300 hover:text-brand-200 px-2 py-1">
          Search
        </button>
        {filtered && (
          <Link href="/admin/orders" className="text-xs text-white/40 hover:text-white px-2 py-1">
            Clear
          </Link>
        )}
      </form>

      <OrderBulkBar />

      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[880px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className="pl-5 py-4 w-8">
                <input type="checkbox" data-order-select-all aria-label="Select all orders on this page" className="accent-brand-500 w-4 h-4" />
              </th>
              <th className="px-5 py-4 text-xs font-medium text-white/40 uppercase tracking-wider">Order</th>
              <SortTh col="customer" label="Customer" />
              <SortTh col="total" label="Total" />
              <SortTh col="status" label="Status" />
              <th className="px-5 py-4 text-xs font-medium text-white/40 uppercase tracking-wider">Payment</th>
              <SortTh col="date" label="Date" />
              <th className="px-5 py-4 text-xs font-medium text-white/40 uppercase tracking-wider"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {orders.map((order) => (
              <tr key={order.id} className="hover:bg-white/2 transition-colors">
                <td className="pl-5 py-4">
                  <input type="checkbox" data-order-select value={order.id} aria-label={`Select order ${order.orderNumber}`} className="accent-brand-500 w-4 h-4" />
                </td>
                <td className="px-5 py-4">
                  <Link href={`/admin/orders/${order.id}`} className="text-sm font-mono font-medium hover:text-brand-400">{order.orderNumber}</Link>
                </td>
                <td className="px-5 py-4">
                  <p className="text-sm font-medium">{order.user?.name ?? 'Guest'}</p>
                  <p className="text-xs text-white/40">{order.email}</p>
                </td>
                <td className="px-5 py-4 text-sm font-bold">{formatPrice(order.total)}</td>
                <td className="px-5 py-4">
                  <Badge variant={statusVariant(order.status)}>{order.status}</Badge>
                </td>
                <td className="px-5 py-4">
                  <div className="flex items-center gap-2">
                    <Badge variant={paymentVariant(order.paymentStatus)}>{order.paymentStatus}</Badge>
                    {order.paymentMethod === 'zelle' && (
                      <span className="text-[10px] uppercase tracking-wider text-white/40">via Zelle</span>
                    )}
                    {order.paymentMethod === 'paylink' && (
                      <span className="text-[10px] uppercase tracking-wider text-amber-300/80">pay link</span>
                    )}
                    {order.salesChannel === 'WHOLESALE' && (
                      <span className="text-[10px] uppercase tracking-wider text-brand-300">Wholesale</span>
                    )}
                  </div>
                </td>
                <td className="px-5 py-4 text-sm text-white/40">{formatDate(order.createdAt)}</td>
                <td className="px-5 py-4">
                  <div className="flex items-center justify-end gap-2">
                    {isOwner && (order.paymentMethod === 'zelle' || order.paymentMethod === 'paylink') && order.paymentStatus === 'UNPAID' && (
                      <MarkPaidButton orderId={order.id} />
                    )}
                    <Link href={`/admin/orders/${order.id}`} className="p-1.5 text-white/30 hover:text-white transition-colors">
                      <Eye className="w-4 h-4" />
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-white/40">
            {filtered ? 'No orders match these filters.' : 'No orders yet.'}
          </p>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className="px-3 py-1.5 rounded-lg border border-white/10 hover:bg-white/5">
              ← Previous
            </Link>
          ) : <span />}
          {page < totalPages ? (
            <Link href={pageHref(page + 1)} className="px-3 py-1.5 rounded-lg border border-white/10 hover:bg-white/5">
              Next →
            </Link>
          ) : <span />}
        </div>
      )}
    </div>
  )
}
