import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { buttonClasses } from '@/components/ui/button'
import { qboStatus } from '@/lib/quickbooks/connection'
import { CARD_PROVIDER, cardLabel, openInvoice } from '@/lib/membership-card'
import { MAX_AUTO_ATTEMPTS } from '@/lib/quickbooks/core'
import { DisconnectQuickBooks, RetryCharge } from './billing-actions'

export const dynamic = 'force-dynamic'

// Membership card billing through QuickBooks Payments (lib/membership-card.ts,
// docs/quickbooks.md): the connection, failed renewals with a retry, and every
// card charge with a link to its invoice (refunds are issued there).

const money = (c: number) => `$${(c / 100).toFixed(2)}`

const OUTCOME: Record<string, { tone: 'ok' | 'err'; text: string }> = {
  connected: { tone: 'ok', text: 'QuickBooks connected.' },
  'not-configured': { tone: 'err', text: 'The QuickBooks app keys are not set on the server yet.' },
  refused: { tone: 'err', text: 'QuickBooks sign-in was refused.' },
  declined: { tone: 'err', text: 'QuickBooks access was not granted.' },
  failed: { tone: 'err', text: 'Connecting QuickBooks failed.' },
}

function chargeBadge(status: string): { variant: 'success' | 'warning' | 'danger' | 'default'; label: string } {
  switch (status) {
    case 'captured':
      return { variant: 'success', label: 'Charged' }
    case 'refunded':
      return { variant: 'default', label: 'Refunded' }
    case 'declined':
      return { variant: 'danger', label: 'Declined' }
    case 'unknown':
      return { variant: 'warning', label: 'No answer — will replay' }
    default:
      return { variant: 'warning', label: 'In progress' }
  }
}

export default async function AdminBillingPage({ searchParams }: { searchParams: Promise<{ quickbooks?: string; why?: string }> }) {
  const sp = await searchParams
  const status = await qboStatus()
  const outcome = sp.quickbooks ? OUTCOME[sp.quickbooks] : null

  const [cardMembers, failing, charges] = await Promise.all([
    prisma.membership.count({ where: { paymentProvider: CARD_PROVIDER, cardId: { not: null }, status: 'ACTIVE' } }),
    prisma.membership.findMany({
      where: {
        paymentProvider: CARD_PROVIDER,
        status: { in: ['ACTIVE', 'PAST_DUE', 'PENDING_PAYMENT'] },
        OR: [{ cardFailures: { gt: 0 } }, { lastCardError: { not: null } }],
      },
      include: { user: { select: { name: true, email: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    }),
    prisma.membershipCharge.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { membership: { select: { userId: true, user: { select: { name: true, email: true } } } } },
    }),
  ])
  const failed = (
    await Promise.all(failing.map(async (m) => ({ m, inv: await openInvoice(m) })))
  ).filter((x) => x.inv)
  const orderNumbers = new Map(
    (
      await prisma.order.findMany({
        where: { id: { in: [...new Set(charges.map((c) => c.orderId))] } },
        select: { id: true, orderNumber: true, paymentStatus: true },
      })
    ).map((o) => [o.id, o]),
  )

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Billing</h1>
        <p className="text-white/40 mt-1">Membership card payments through QuickBooks Payments. Zelle works alongside it unchanged.</p>
      </div>

      {outcome && (
        <div
          className={`rounded-xl p-3 mb-6 text-sm border ${
            outcome.tone === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          {outcome.text} {sp.why ? <span className="text-white/60">{sp.why}</span> : null}
        </div>
      )}

      {/* Connection */}
      <div className="glass rounded-2xl p-6 mb-6" data-testid="qbo-connection">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">QuickBooks</h2>
            {status.connected ? (
              <p className="text-sm text-white/60 mt-1">
                Connected to <strong className="text-white">{status.companyName ?? `company ${status.realmId}`}</strong>
                {status.connectedBy ? ` by ${status.connectedBy}` : ''}
                {status.connectedAt ? ` on ${formatDate(status.connectedAt)}` : ''}. Card payment is offered to members.
              </p>
            ) : status.configured ? (
              <p className="text-sm text-white/60 mt-1">
                Not connected. Members see Zelle only. Connect the QuickBooks company that takes the membership payments
                (QuickBooks Payments must be turned on for it).
              </p>
            ) : (
              <p className="text-sm text-white/60 mt-1">
                Not set up on the server: {status.missing.join(', ')}. Members see Zelle only. See docs/quickbooks.md.
              </p>
            )}
            <div className="text-xs text-white/40 mt-3 space-y-1">
              <div>Environment: {status.env}</div>
              <div>Redirect URI: <code className="text-white/60">{status.redirectUri}</code></div>
              {status.refreshedAt && <div>Token refreshed: {formatDate(status.refreshedAt)}</div>}
              {status.lastError && <div className="text-amber-300">Last error: {status.lastError}</div>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={status.connected ? 'success' : 'default'}>{status.connected ? 'Connected' : 'Off'}</Badge>
            {status.configured && (
              <a href="/api/admin/quickbooks/connect" className={buttonClasses({ size: 'sm', variant: status.connected ? 'secondary' : 'primary' })}>
                {status.connected ? 'Reconnect' : 'Connect QuickBooks'}
              </a>
            )}
            {status.connected && <DisconnectQuickBooks />}
          </div>
        </div>
        {status.connected && (
          <p className="text-xs text-white/40 mt-4">
            {cardMembers} active member{cardMembers === 1 ? '' : 's'} paying by card. Renewals are charged by the daily
            cron <code>/api/cron/membership-card-renewals</code>; a decline is retried up to {MAX_AUTO_ATTEMPTS} times
            in all while the member is in the normal overdue grace.
          </p>
        )}
      </div>

      {/* Failed */}
      <h2 className="text-sm font-semibold uppercase tracking-wider text-white/40 mb-3">Failed card renewals</h2>
      <div className="glass rounded-2xl overflow-hidden mb-8" data-testid="failed-charges">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Member</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Card</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Invoice</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Attempts</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Last error</th>
              <th className="px-5 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {failed.map(({ m, inv }) => (
              <tr key={m.id}>
                <td className="px-5 py-3 text-sm">
                  <Link href={`/admin/customers/${m.userId}`} className="hover:text-brand-400">{m.user.name ?? m.user.email}</Link>
                  <div className="text-xs text-white/40">{m.status.replace('_', ' ').toLowerCase()}</div>
                </td>
                <td className="px-5 py-3 text-sm text-white/70">{cardLabel(m)}</td>
                <td className="px-5 py-3 text-sm">
                  <Link href={`/admin/orders/${inv!.id}`} className="text-brand-400 text-xs font-mono">{inv!.orderNumber}</Link>
                  <div className="text-xs text-white/40">{money(inv!.total)}</div>
                </td>
                <td className="px-5 py-3 text-sm text-white/60">
                  {m.cardFailures}
                  {m.nextCardAttemptAt ? <div className="text-xs text-white/40">next {formatDate(m.nextCardAttemptAt)}</div> : null}
                </td>
                <td className="px-5 py-3 text-xs text-white/50 max-w-xs">{m.lastCardError ?? '—'}</td>
                <td className="px-5 py-3 text-right">
                  {status.connected && <RetryCharge membershipId={m.id} />}
                </td>
              </tr>
            ))}
            {failed.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center text-white/30 text-sm">No failed card renewals.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Charges */}
      <h2 className="text-sm font-semibold uppercase tracking-wider text-white/40 mb-3">Card charges</h2>
      <div className="glass rounded-2xl overflow-hidden" data-testid="card-charges">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">When</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Member</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Invoice</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Amount</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">Status</th>
              <th className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">QuickBooks</th>
              <th className="px-5 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {charges.map((c) => {
              const b = chargeBadge(c.status)
              const o = orderNumbers.get(c.orderId)
              const refundable = (c.status === 'captured' || c.status === 'refunded') && c.refundedCents < c.amountCents
              return (
                <tr key={c.id}>
                  <td className="px-5 py-3 text-sm text-white/60">{formatDate(c.createdAt)}</td>
                  <td className="px-5 py-3 text-sm">
                    {c.membership.user.name ?? c.membership.user.email}
                    <div className="text-xs text-white/40">{c.trigger.replace('_', ' ')} · attempt {c.attempt}</div>
                  </td>
                  <td className="px-5 py-3 text-xs font-mono">
                    <Link href={`/admin/orders/${c.orderId}`} className="text-brand-400">{o?.orderNumber ?? c.orderId}</Link>
                  </td>
                  <td className="px-5 py-3 text-sm">
                    {money(c.amountCents)}
                    {c.refundedCents > 0 && <div className="text-xs text-white/40">{money(c.refundedCents)} refunded</div>}
                  </td>
                  <td className="px-5 py-3">
                    <Badge variant={b.variant}>{b.label}</Badge>
                    {c.message && c.status !== 'declined' && <div className="text-xs text-amber-300 mt-1 max-w-xs">{c.message}</div>}
                    {c.status === 'declined' && c.message && <div className="text-xs text-white/40 mt-1 max-w-xs">{c.message}</div>}
                  </td>
                  <td className="px-5 py-3 text-xs text-white/50">
                    {c.salesReceiptId ? `Sales receipt ${c.salesReceiptId}` : c.bookError ? <span className="text-amber-300">{c.bookError}</span> : c.status === 'captured' ? 'Not booked yet' : '—'}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {refundable && o?.paymentStatus !== 'REFUNDED' && (
                      <Link href={`/admin/orders/${c.orderId}#refund`} className="text-xs text-amber-400 hover:text-amber-300">Refund</Link>
                    )}
                  </td>
                </tr>
              )
            })}
            {charges.length === 0 && (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-white/30 text-sm">No card charges yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
