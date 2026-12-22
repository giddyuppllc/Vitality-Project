export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { WholesaleStatus } from '@prisma/client'
import { ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { Badge } from '@/components/ui/badge'
import { formatCents, getQuoteEditorRows, infoRequestItemLabel } from '@/lib/wholesale'
import {
  WholesaleAccountActions,
  WholesaleInfoRequestForm,
  WholesaleQuoteEditor,
} from '@/components/admin/wholesale-admin'

const statusVariant = (s: WholesaleStatus) =>
  s === 'APPROVED' ? 'success' : s === 'PENDING' || s === 'INFO_REQUESTED' ? 'warning' : s === 'SUSPENDED' ? 'danger' : 'default'

const statusLabel = (s: WholesaleStatus) => (s === 'INFO_REQUESTED' ? 'INFO REQUESTED' : s)

const HISTORY_LABEL: Record<string, string> = {
  'wholesale.info_request': 'requested more information',
  'wholesale.info_received': 'documents received',
  'wholesale.pricing': 'pricing updated',
}

const REQUEST_STATUS: Record<string, string> = {
  OPEN: 'Waiting on them',
  RESPONDED: 'Answered',
  SUPERSEDED: 'Replaced by a newer request',
}

/** Server-rendered per request, so reading the clock here is stable. */
function isPast(d: Date) {
  return d.getTime() <= Date.now()
}

function fileSize(n: number) {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export default async function AdminWholesaleAccountPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const account = await prisma.wholesaleAccount.findUnique({
    where: { id },
    include: { user: { select: { id: true, email: true, name: true, passwordHash: true, createdAt: true } } },
  })
  if (!account) notFound()

  const [reviewer, orders, history, quoteRows, infoRequests, looseDocs] = await Promise.all([
    account.reviewedById
      ? prisma.user.findUnique({ where: { id: account.reviewedById }, select: { email: true, name: true } })
      : null,
    account.userId
      ? prisma.order.findMany({
          where: { userId: account.userId, salesChannel: 'WHOLESALE' },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: { id: true, orderNumber: true, createdAt: true, subtotal: true, status: true, paymentStatus: true, paymentMethod: true },
        })
      : [],
    prisma.auditLog.findMany({
      where: { entityType: 'WholesaleAccount', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, action: true, userEmail: true, createdAt: true },
    }),
    getQuoteEditorRows(id),
    prisma.wholesaleInfoRequest.findMany({
      where: { accountId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        items: true,
        message: true,
        status: true,
        reply: true,
        respondedAt: true,
        expiresAt: true,
        createdAt: true,
        documents: { orderBy: { createdAt: 'asc' }, select: { id: true, fileName: true, sizeBytes: true, mimeType: true } },
      },
    }),
    prisma.wholesaleDocument.findMany({
      where: { accountId: id, requestId: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, fileName: true, sizeBytes: true, createdAt: true },
    }),
  ])

  const fields: Array<[string, React.ReactNode]> = [
    ['Business', account.businessName],
    ['Contact', account.contactName],
    ['Email', <a key="e" href={`mailto:${account.email}`} className="text-brand-400 hover:text-brand-300">{account.email}</a>],
    ['Phone', account.phone ? <a key="p" href={`tel:${account.phone}`} className="text-brand-400 hover:text-brand-300">{account.phone}</a> : null],
    [
      'Website',
      account.website && /^https?:\/\//i.test(account.website) ? (
        <a key="w" href={account.website} target="_blank" rel="noopener noreferrer nofollow" className="text-brand-400 hover:text-brand-300 break-all">
          {account.website}
        </a>
      ) : (
        account.website
      ),
    ],
    ['Business type', account.businessType],
    ['Tax ID', account.taxId],
    ['Ship-to state', account.shippingState],
    ['Expected volume', account.expectedVolume],
    ['Received', formatDate(account.createdAt)],
    ['Last reviewed', account.reviewedAt ? `${formatDate(account.reviewedAt)}${reviewer ? ` by ${reviewer.name ?? reviewer.email}` : ''}` : null],
  ]

  return (
    <div className="max-w-5xl">
      <Link href="/admin/wholesale" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white mb-6">
        <ArrowLeft className="w-4 h-4" /> Wholesale
      </Link>
      <div className="flex flex-wrap items-center gap-3 mb-8">
        <h1 className="text-2xl font-bold">{account.businessName}</h1>
        <Badge variant={statusVariant(account.status)}>{statusLabel(account.status)}</Badge>
      </div>

      <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
        <div className="space-y-6">
          <div className="glass rounded-2xl p-6">
            <h2 className="font-semibold mb-4">Inquiry</h2>
            <dl className="grid sm:grid-cols-[160px_1fr] gap-x-4 gap-y-2 text-sm">
              {fields
                .filter(([, v]) => v !== null && v !== undefined && v !== '')
                .map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-white/40">{k}</dt>
                    <dd className="text-white/80">{v}</dd>
                  </div>
                ))}
            </dl>
            {account.message && (
              <div className="mt-5 pt-5 border-t border-white/10">
                <p className="text-xs uppercase tracking-wider text-white/40 mb-2">Message</p>
                <p className="text-sm text-white/70 whitespace-pre-wrap">{account.message}</p>
              </div>
            )}
          </div>

          <div className="glass rounded-2xl p-6">
            <h2 className="font-semibold mb-4">Information requests &amp; documents</h2>
            {infoRequests.length === 0 && looseDocs.length === 0 ? (
              <p className="text-sm text-white/40">Nothing requested yet.</p>
            ) : (
              <ul className="space-y-4">
                {infoRequests.map((r) => {
                  const expired = r.status === 'OPEN' && isPast(r.expiresAt)
                  return (
                    <li key={r.id} className="rounded-xl border border-white/10 p-4 text-sm">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
                        <span className="text-white/40">Asked {formatDate(r.createdAt)}</span>
                        <span className={r.status === 'RESPONDED' ? 'text-emerald-300' : expired ? 'text-red-300' : 'text-amber-300'}>
                          {expired ? 'Link expired — not answered' : (REQUEST_STATUS[r.status] ?? r.status)}
                        </span>
                        {r.respondedAt && <span className="text-white/40">answered {formatDate(r.respondedAt)}</span>}
                      </div>
                      {r.items.length > 0 && (
                        <p className="text-white/70">{r.items.map(infoRequestItemLabel).join(' · ')}</p>
                      )}
                      {r.message && <p className="text-white/50 whitespace-pre-wrap mt-1">{r.message}</p>}
                      {(r.reply || r.documents.length > 0) && (
                        <div className="mt-3 pt-3 border-t border-white/10 space-y-2">
                          {r.reply && (
                            <div>
                              <p className="text-xs uppercase tracking-wider text-white/40 mb-1">Their reply</p>
                              <p className="text-white/80 whitespace-pre-wrap">{r.reply}</p>
                            </div>
                          )}
                          {r.documents.length > 0 && (
                            <ul className="space-y-1">
                              {r.documents.map((d) => (
                                <li key={d.id}>
                                  <a href={`/api/admin/wholesale/documents/${d.id}`} className="text-brand-400 hover:text-brand-300">
                                    {d.fileName}
                                  </a>
                                  <span className="text-white/40"> · {fileSize(d.sizeBytes)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
                {looseDocs.length > 0 && (
                  <li className="text-sm">
                    <p className="text-xs uppercase tracking-wider text-white/40 mb-1">Other documents</p>
                    <ul className="space-y-1">
                      {looseDocs.map((d) => (
                        <li key={d.id}>
                          <a href={`/api/admin/wholesale/documents/${d.id}`} className="text-brand-400 hover:text-brand-300">{d.fileName}</a>
                          <span className="text-white/40"> · {fileSize(d.sizeBytes)} · {formatDate(d.createdAt)}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                )}
              </ul>
            )}
          </div>

          <WholesaleQuoteEditor
            id={account.id}
            status={account.status}
            rows={quoteRows}
            version={account.pricingUpdatedAt ? account.pricingUpdatedAt.toISOString() : null}
            note={account.quoteNote ?? ''}
          />

          <div className="glass rounded-2xl p-6">
            <h2 className="font-semibold mb-4">Wholesale orders</h2>
            {orders.length === 0 ? (
              <p className="text-sm text-white/40">No orders yet.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {orders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                    <Link href={`/admin/orders/${o.id}`} className="font-mono hover:text-brand-300">{o.orderNumber}</Link>
                    <span className="text-white/40">{formatDate(o.createdAt)}</span>
                    <span className="text-white/60">{o.status} · {o.paymentStatus}{o.paymentMethod === 'paylink' ? ' · pay link' : o.paymentMethod === 'zelle' ? ' · Zelle' : ''}</span>
                    <span className="ml-auto font-mono">{formatCents(o.subtotal)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="glass rounded-2xl p-6">
            <h2 className="font-semibold mb-4">History</h2>
            {history.length === 0 ? (
              <p className="text-sm text-white/40">No changes yet.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="flex flex-wrap gap-x-3">
                    <span className="text-white/40">{formatDate(h.createdAt)}</span>
                    <span className="text-white/80">{HISTORY_LABEL[h.action] ?? h.action.replace('wholesale.', '')}</span>
                    <span className="text-white/40">{h.userEmail ?? ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <WholesaleAccountActions id={account.id} status={account.status} adminNotes={account.adminNotes ?? ''} />
          {(account.status === 'PENDING' || account.status === 'INFO_REQUESTED') && (
            <WholesaleInfoRequestForm id={account.id} status={account.status} />
          )}
          <div className="glass rounded-2xl p-6 text-sm">
            <h2 className="font-semibold mb-3">Login</h2>
            {account.user ? (
              <div className="space-y-1">
                <Link href={`/admin/customers/${account.user.id}`} className="text-brand-400 hover:text-brand-300">
                  {account.user.name ?? account.user.email}
                </Link>
                <p className="text-white/50">
                  {account.user.passwordHash ? 'Password set — can sign in.' : 'No password yet — waiting on the set-password link.'}
                </p>
              </div>
            ) : (
              <p className="text-white/50">
                Not linked yet. Approving links the login with this email, or creates one and emails a set-password link.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
