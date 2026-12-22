export const dynamic = 'force-dynamic'

import Link from 'next/link'
import type { Prisma, WholesaleStatus } from '@prisma/client'
import { Store } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { Badge } from '@/components/ui/badge'
import { formatCents, getWholesaleMinOrderCents } from '@/lib/wholesale'
import { WholesaleMinimumForm } from '@/components/admin/wholesale-admin'

const STATUSES: WholesaleStatus[] = ['PENDING', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'SUSPENDED']

const STATUS_LABEL: Record<WholesaleStatus, string> = {
  PENDING: 'Pending',
  INFO_REQUESTED: 'Info requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  SUSPENDED: 'Suspended',
}

const statusVariant = (s: WholesaleStatus) =>
  s === 'APPROVED' ? 'success' : s === 'PENDING' || s === 'INFO_REQUESTED' ? 'warning' : s === 'SUSPENDED' ? 'danger' : 'default'

type Props = { searchParams: Promise<{ status?: string; q?: string }> }

export default async function AdminWholesalePage({ searchParams }: Props) {
  await requireAdminPage()
  const sp = await searchParams
  const q = (sp.q ?? '').trim()
  const status = STATUSES.find((s) => s === sp.status)

  const where: Prisma.WholesaleAccountWhereInput = {
    ...(status ? { status } : {}),
    ...(q
      ? {
          OR: [
            { businessName: { contains: q, mode: 'insensitive' } },
            { contactName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}),
  }

  const [accounts, counts, minimum, openOrders] = await Promise.all([
    prisma.wholesaleAccount.findMany({ where, orderBy: [{ createdAt: 'desc' }], take: 200 }),
    prisma.wholesaleAccount.groupBy({ by: ['status'], _count: { _all: true } }),
    getWholesaleMinOrderCents(),
    prisma.order.count({ where: { salesChannel: 'WHOLESALE', paymentStatus: 'UNPAID', status: 'PENDING' } }),
  ])
  const countOf = (s?: WholesaleStatus) =>
    s ? (counts.find((c) => c.status === s)?._count._all ?? 0) : counts.reduce((n, c) => n + c._count._all, 0)

  const href = (s?: WholesaleStatus) => {
    const usp = new URLSearchParams()
    if (s) usp.set('status', s)
    if (q) usp.set('q', q)
    const qs = usp.toString()
    return `/admin/wholesale${qs ? `?${qs}` : ''}`
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-6 mb-8">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Store className="w-6 h-6 text-brand-400" /> Wholesale
          </h1>
          <p className="text-white/40 mt-1">
            Inquiries and approved accounts. Standard wholesale prices are set per product size in the pricing grid;
            each account can be quoted its own prices on its page.
          </p>
          {countOf('PENDING') > 0 && (
            <p className="mt-3">
              <Link
                href={href('PENDING')}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-sm text-amber-300 hover:bg-amber-500/20"
              >
                <span className="inline-flex min-w-5 justify-center rounded-full bg-amber-500/30 px-1.5 text-xs font-semibold">
                  {countOf('PENDING')}
                </span>
                awaiting review
              </Link>
              {countOf('INFO_REQUESTED') > 0 && (
                <span className="ml-3 text-sm text-white/40">
                  {countOf('INFO_REQUESTED')} waiting on the business for information
                </span>
              )}
            </p>
          )}
          <p className="text-sm mt-2">
            <Link
              href="/admin/orders?channel=WHOLESALE&payment=UNPAID"
              className="text-brand-400 hover:text-brand-300"
            >
              {openOrders} unpaid wholesale order{openOrders === 1 ? '' : 's'}
            </Link>
            <span className="text-white/30"> · </span>
            <Link href="/admin/orders?channel=WHOLESALE" className="text-white/50 hover:text-white">
              all wholesale orders
            </Link>
          </p>
        </div>
        <WholesaleMinimumForm initialCents={minimum} label={formatCents(minimum)} />
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Link
          href={href()}
          className={`px-3 py-1.5 rounded-lg text-sm ${!status ? 'bg-brand-500/15 text-brand-300' : 'text-white/50 hover:text-white hover:bg-white/5'}`}
        >
          All <span className="text-white/40">{countOf()}</span>
        </Link>
        {STATUSES.map((s) => (
          <Link
            key={s}
            href={href(s)}
            className={`px-3 py-1.5 rounded-lg text-sm ${status === s ? 'bg-brand-500/15 text-brand-300' : 'text-white/50 hover:text-white hover:bg-white/5'}`}
          >
            {STATUS_LABEL[s]}{' '}
            {s === 'PENDING' && countOf(s) > 0 ? (
              <span className="ml-0.5 inline-flex min-w-5 justify-center rounded-full bg-amber-500/20 px-1.5 text-xs font-semibold text-amber-300">
                {countOf(s)}
              </span>
            ) : (
              <span className="text-white/40">{countOf(s)}</span>
            )}
          </Link>
        ))}
        <form method="get" action="/admin/wholesale" className="ml-auto flex items-center gap-2">
          {status && <input type="hidden" name="status" value={status} />}
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Business, contact or email"
            aria-label="Search wholesale accounts"
            className="bg-dark-700 border border-white/10 rounded-lg text-sm px-3 py-1.5 w-64"
          />
          <button type="submit" className="text-xs uppercase tracking-wider text-brand-300 hover:text-brand-200 px-2 py-1">
            Search
          </button>
        </form>
      </div>

      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/5 text-left">
              {['Business', 'Contact', 'Type / state', 'Volume', 'Status', 'Received'].map((h) => (
                <th key={h} className="px-5 py-4 text-xs font-medium text-white/40 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {accounts.map((a) => (
              <tr key={a.id} className="hover:bg-white/[0.02]">
                <td className="px-5 py-4">
                  <Link href={`/admin/wholesale/${a.id}`} className="font-medium hover:text-brand-300">
                    {a.businessName}
                  </Link>
                </td>
                <td className="px-5 py-4">
                  <p className="text-sm">{a.contactName}</p>
                  <p className="text-xs text-white/40">{a.email}</p>
                </td>
                <td className="px-5 py-4 text-sm text-white/60">
                  {a.businessType ?? '—'}
                  {a.shippingState ? ` · ${a.shippingState}` : ''}
                </td>
                <td className="px-5 py-4 text-sm text-white/60">{a.expectedVolume ?? '—'}</td>
                <td className="px-5 py-4">
                  <Badge variant={statusVariant(a.status)}>{STATUS_LABEL[a.status]}</Badge>
                </td>
                <td className="px-5 py-4 text-sm text-white/40">{formatDate(a.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {accounts.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-white/40">
            {q || status ? 'No wholesale accounts match.' : 'No wholesale inquiries yet.'}
          </p>
        )}
      </div>
    </div>
  )
}
