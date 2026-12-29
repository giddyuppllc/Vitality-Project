import Link from 'next/link'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { parseDateOnly } from '@/lib/admin/date-range'

export const dynamic = 'force-dynamic'

/**
 * One place for the owner's spreadsheets. Every file is retail data only —
 * supplier cost stays in Pricing & margins (its own export there).
 */
export default async function ExportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams
  const from = parseDateOnly(sp.from) ? (sp.from as string) : ''
  const to = parseDateOnly(sp.to) ? (sp.to as string) : ''
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams(extra)
    if (from) p.set('from', from)
    if (to) p.set('to', to)
    return p.toString()
  }
  const rangeText = from || to ? `${from || 'the start'} to ${to || 'today'}` : 'all time'

  const files: Array<{ title: string; text: string; href: string; ranged: boolean }> = [
    { title: 'Orders', text: 'Every order in the range: customer, items, totals, discount, payment and shipping status.', href: `/api/admin/orders/export?${qs({})}`, ranged: true },
    { title: 'Customers', text: 'Customers who signed up in the range, with membership, paid orders and lifetime spend.', href: `/api/admin/exports?${qs({ kind: 'customers' })}`, ranged: true },
    { title: 'Members', text: 'Memberships started in the range: tier, status, monthly rate (and any new rate from the next renewal), renewal date.', href: `/api/admin/exports?${qs({ kind: 'members' })}`, ranged: true },
    { title: 'Products & prices', text: 'Every size of every product: store price, member price, stock and status. Retail only.', href: `/api/admin/exports?kind=products`, ranged: false },
    { title: 'Discount code usage', text: 'Orders in the range that used a discount code, with the order totals.', href: `/api/admin/exports?${qs({ kind: 'discount-usage' })}`, ranged: true },
  ]

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold">Data exports</h1>
        <p className="text-white/40 mt-1 text-sm">
          Download spreadsheets (CSV) of the store&apos;s data. Sales by day, product and category, tax and refunds are under{' '}
          <Link href="/admin/reports" className="text-brand-300 hover:underline">
            Sales reports
          </Link>
          .
        </p>
      </div>

      <form method="get" className="glass rounded-2xl p-5 flex flex-wrap items-end gap-4">
        <label className="text-sm text-white/70">
          From
          <input type="date" name="from" defaultValue={from} className="block mt-1 px-3 py-2 rounded-xl bg-dark-700 border border-white/10 text-white" />
        </label>
        <label className="text-sm text-white/70">
          To
          <input type="date" name="to" defaultValue={to} className="block mt-1 px-3 py-2 rounded-xl bg-dark-700 border border-white/10 text-white" />
        </label>
        <Button type="submit" variant="secondary">
          Use these dates
        </Button>
        {(from || to) && (
          <Link href="/admin/exports" className="text-sm text-white/50 hover:text-white">
            Clear
          </Link>
        )}
        <p className="text-xs text-white/40 w-full">Dates are whole days in UTC. Showing: {rangeText}.</p>
      </form>

      <div className="grid sm:grid-cols-2 gap-4">
        {files.map((f) => (
          <div key={f.title} className="glass rounded-2xl p-5 flex flex-col gap-3" data-testid={`export-${f.title}`}>
            <div>
              <h2 className="font-semibold">{f.title}</h2>
              <p className="text-sm text-white/50 mt-1">{f.text}</p>
              <p className="text-xs text-white/35 mt-1">{f.ranged ? `Range: ${rangeText}` : 'Current catalogue'}</p>
            </div>
            <a href={f.href} className="mt-auto inline-flex items-center gap-2 text-sm font-medium text-brand-300 hover:underline">
              <Download className="w-4 h-4" /> Download CSV
            </a>
          </div>
        ))}
      </div>
    </div>
  )
}
