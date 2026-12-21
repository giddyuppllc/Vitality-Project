import Link from 'next/link'
import { Boxes, Search } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { Badge } from '@/components/ui/badge'
import { EmptyRow, ExportLink, Pager, StatCard, TabLinks, buttonCls, fmtDateTime, hrefWith, inputCls, tdCls, thCls } from '@/components/admin/list-kit'
import { listRestockWaiting, listStockMovements } from '@/lib/admin/stock-movements'
import { STOCK_REASONS, STOCK_REASON_LABELS } from '@/lib/stock-ledger'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Stock movements' }

type SP = { q?: string; reason?: string; from?: string; to?: string; productId?: string; page?: string; tab?: string }

export default async function StockPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  const tab = sp.tab === 'waiting' ? 'waiting' : 'movements'
  const f = { q: sp.q?.trim() || undefined, reason: sp.reason || undefined, from: sp.from || undefined, to: sp.to || undefined, productId: sp.productId || undefined }
  const [list, waiting, product] = await Promise.all([
    listStockMovements({ ...f, page: Number.parseInt(sp.page ?? '1', 10) || 1 }),
    listRestockWaiting(),
    f.productId ? prisma.product.findUnique({ where: { id: f.productId }, select: { id: true, name: true } }) : null,
  ])
  const base = '/admin/stock'
  const keep = { q: f.q, reason: f.reason, from: f.from, to: f.to, productId: f.productId }
  const waitingTotal = waiting.reduce((s, w) => s + w.waiting, 0)
  const sales = list.stats.byReason.SALE

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Boxes className="w-6 h-6 text-brand-400" /> Stock movements
          </h1>
          <p className="text-white/40 mt-1 max-w-2xl">
            Every change to a stock level — sales, restocks, adjustments, returns and corrections — with the level after it. Adjust stock from a
            product&apos;s edit page.
          </p>
        </div>
        {tab === 'movements' && <ExportLink href={hrefWith('/api/admin/stock-movements', { ...keep, format: 'csv' })} />}
      </div>

      <TabLinks
        active={tab}
        tabs={[
          { key: 'movements', label: 'Movements', href: hrefWith(base, keep), count: list.total },
          { key: 'waiting', label: 'Waiting for restock', href: hrefWith(base, { tab: 'waiting' }), count: waitingTotal },
        ]}
      />

      {tab === 'movements' ? (
        <>
          {product && (
            <p className="mb-3 text-sm text-white/60">
              Showing <Link href={`/admin/products/${product.id}/edit`} className="text-brand-400 hover:text-brand-300">{product.name}</Link> only ·{' '}
              <Link href={hrefWith(base, { ...keep, productId: null })} className="underline">show every product</Link>
            </p>
          )}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <StatCard label="Movements" value={list.total.toLocaleString()} />
            <StatCard label="Units in" value={`+${list.stats.unitsIn.toLocaleString()}`} tone="good" />
            <StatCard label="Units out" value={list.stats.unitsOut.toLocaleString()} tone="warn" />
            <StatCard label="Sold" value={Math.abs(sales?.units ?? 0).toLocaleString()} hint={`${(sales?.count ?? 0).toLocaleString()} sale line${sales?.count === 1 ? '' : 's'}`} tone="brand" />
          </div>

          <form method="get" action={base} className="flex flex-wrap gap-2 mb-4">
            {f.productId ? <input type="hidden" name="productId" value={f.productId} /> : null}
            <label className="sr-only" htmlFor="sm-q">Search movements</label>
            <input id="sm-q" name="q" defaultValue={f.q} placeholder="Product, size, note, admin email or order id" className={`${inputCls} flex-1 min-w-[220px]`} />
            <label className="sr-only" htmlFor="sm-reason">Reason</label>
            <select id="sm-reason" name="reason" defaultValue={f.reason ?? ''} className={inputCls}>
              <option value="">All reasons</option>
              {STOCK_REASONS.map((r) => (
                <option key={r} value={r}>{STOCK_REASON_LABELS[r]}</option>
              ))}
            </select>
            <label className="sr-only" htmlFor="sm-from">From date</label>
            <input id="sm-from" type="date" name="from" defaultValue={f.from} className={inputCls} />
            <label className="sr-only" htmlFor="sm-to">To date</label>
            <input id="sm-to" type="date" name="to" defaultValue={f.to} className={inputCls} />
            <button type="submit" className={buttonCls}><Search className="w-4 h-4" /> Filter</button>
            {(f.q || f.reason || f.from || f.to) && (
              <Link href={hrefWith(base, { productId: f.productId })} className={buttonCls}>Clear</Link>
            )}
          </form>

          <div className="glass rounded-2xl overflow-x-auto">
            <table className="w-full min-w-[900px]">
              <thead>
                <tr className="border-b border-white/5 text-left">
                  <th className={thCls}>When</th>
                  <th className={thCls}>Product</th>
                  <th className={`${thCls} text-right`}>Change</th>
                  <th className={`${thCls} text-right`}>Level after</th>
                  <th className={thCls}>Reason</th>
                  <th className={thCls}>Note</th>
                  <th className={thCls}>By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {list.rows.map((m) => (
                  <tr key={m.id} className="hover:bg-white/[0.02] align-top">
                    <td className={`${tdCls} text-white/60 whitespace-nowrap`}>{fmtDateTime(m.createdAt)}</td>
                    <td className={tdCls}>
                      <Link href={`/admin/products/${m.productId}/edit`} className="font-medium hover:text-brand-400">{m.productName}</Link>
                      {m.variantName && <div className="text-xs text-white/40">{m.variantName}</div>}
                    </td>
                    <td className={`${tdCls} text-right font-semibold tabular-nums ${m.delta > 0 ? 'text-emerald-300' : m.delta < 0 ? 'text-red-300' : 'text-white/50'}`}>
                      {m.delta > 0 ? `+${m.delta}` : m.delta}
                    </td>
                    <td className={`${tdCls} text-right tabular-nums`}>{m.resultingLevel}</td>
                    <td className={tdCls}>
                      <Badge variant={m.reason === 'SALE' ? 'info' : m.reason === 'RESTOCK' || m.reason === 'RETURN' || m.reason === 'CANCEL_RESTORE' ? 'success' : 'default'}>
                        {STOCK_REASON_LABELS[m.reason]}
                      </Badge>
                      {m.orderId && (
                        <Link href={`/admin/orders/${m.orderId}`} className="block text-xs text-brand-400 hover:text-brand-300 mt-1">
                          Order #{m.orderNumber ?? m.orderId.slice(0, 8)}
                        </Link>
                      )}
                    </td>
                    <td className={`${tdCls} text-white/60 max-w-xs`}>{m.note ?? <span className="text-white/25">—</span>}</td>
                    <td className={`${tdCls} text-white/50 text-xs break-all`}>{m.actorEmail ?? (m.reason === 'SALE' ? 'Checkout' : '—')}</td>
                  </tr>
                ))}
                {list.rows.length === 0 && (
                  <EmptyRow colSpan={7}>
                    {f.q || f.reason || f.from || f.to ? 'No stock movements match these filters.' : 'No stock movements recorded yet. Sales, adjustments and size edits appear here as they happen.'}
                  </EmptyRow>
                )}
              </tbody>
            </table>
          </div>
          <Pager page={list.page} pages={list.pages} href={(n) => hrefWith(base, { ...keep, page: n })} />
        </>
      ) : (
        <div className="glass rounded-2xl overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead>
              <tr className="border-b border-white/5 text-left">
                <th className={thCls}>Product</th>
                <th className={thCls}>Size</th>
                <th className={`${thCls} text-right`}>Waiting</th>
                <th className={`${thCls} text-right`}>Stock now</th>
                <th className={thCls}>Waiting since</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {waiting.map((w) => (
                <tr key={`${w.productId}:${w.sizeName}`} className="hover:bg-white/[0.02]">
                  <td className={tdCls}>
                    <Link href={`/admin/products/${w.productId}/edit`} className="font-medium hover:text-brand-400">{w.productName}</Link>
                    {w.productStatus && w.productStatus !== 'ACTIVE' && <span className="ml-2 text-xs text-amber-300">{w.productStatus.toLowerCase()}</span>}
                  </td>
                  <td className={`${tdCls} text-white/70`}>{w.sizeName ?? '—'}</td>
                  <td className={`${tdCls} text-right font-semibold tabular-nums text-emerald-300`}>{w.waiting}</td>
                  <td className={`${tdCls} text-right tabular-nums ${w.inventory > 0 ? 'text-white' : 'text-amber-300'}`}>{w.inventory}</td>
                  <td className={`${tdCls} text-white/50 whitespace-nowrap`}>{w.since ? fmtDateTime(w.since) : '—'}</td>
                </tr>
              ))}
              {waiting.length === 0 && <EmptyRow colSpan={5}>No one is waiting for a restock. Shoppers can ask to be emailed from a sold-out size on its product page.</EmptyRow>}
            </tbody>
          </table>
          {waiting.length > 0 && (
            <p className="px-5 py-3 text-xs text-white/40 border-t border-white/5">
              Each shopper is emailed once by the daily stock job after their size has stock again.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
