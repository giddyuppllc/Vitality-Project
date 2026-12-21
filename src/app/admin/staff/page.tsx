import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { ShieldCheck, Check, X } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { Badge } from '@/components/ui/badge'
import { EmptyRow, fmtDateTime, tdCls, thCls } from '@/components/admin/list-kit'
import { StaffAddForm, StaffRoleSelect } from '@/components/admin/staff-role-form'

export const dynamic = 'force-dynamic'

const CAN = ['Order list and order pages', 'Packing slips', 'Orders CSV', 'Tracking numbers', 'Processing / Shipped / Delivered (one or in bulk)', 'Fulfilments (ship, status)']
const CANNOT = ['Mark paid, refund or cancel', 'Order notes', 'Customer records', 'Products, pricing, margins', 'Settings, reports, affiliates, marketing']

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const session = await getServerSession(authOptions)
  if (session?.user?.role !== 'ADMIN') redirect('/auth/login')
  const { email } = await searchParams

  const [staff, changes] = await Promise.all([
    prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'FULFILMENT'] } },
      select: { id: true, email: true, name: true, role: true },
      orderBy: [{ role: 'asc' }, { email: 'asc' }],
    }),
    prisma.auditLog.findMany({
      where: { action: 'staff.role_change' },
      orderBy: { createdAt: 'desc' },
      take: 15,
      select: { id: true, createdAt: true, userEmail: true, metadata: true },
    }),
  ])

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-brand-400" /> Staff &amp; roles
        </h1>
        <p className="text-white/40 mt-1">Who can open this console, and how much of it.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div className="glass rounded-2xl p-5">
          <p className="text-sm font-semibold mb-2">Fulfilment staff can</p>
          <ul className="space-y-1 text-sm text-white/60">
            {CAN.map((c) => (
              <li key={c} className="flex items-start gap-2"><Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />{c}</li>
            ))}
          </ul>
        </div>
        <div className="glass rounded-2xl p-5">
          <p className="text-sm font-semibold mb-2">Fulfilment staff cannot</p>
          <ul className="space-y-1 text-sm text-white/60">
            {CANNOT.map((c) => (
              <li key={c} className="flex items-start gap-2"><X className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />{c}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mb-6">
        <StaffAddForm initialEmail={email ?? ''} />
        <p className="text-xs text-white/35 mt-2">
          The person needs a store account first. A role change reaches their open session within a few minutes.
        </p>
      </div>

      <div className="glass rounded-2xl overflow-x-auto mb-6">
        <table className="w-full min-w-[560px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>Person</th>
              <th className={thCls}>Role</th>
              <th className={thCls}>Change</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {staff.map((u) => (
              <tr key={u.id}>
                <td className={tdCls}>
                  <p className="font-medium">{u.name ?? u.email}</p>
                  <p className="text-xs text-white/40">{u.email}</p>
                </td>
                <td className={tdCls}>
                  <Badge variant={u.role === 'ADMIN' ? 'info' : 'success'}>{u.role === 'ADMIN' ? 'Admin' : 'Fulfilment'}</Badge>
                </td>
                <td className={tdCls}>
                  <StaffRoleSelect email={u.email} role={u.role as 'ADMIN' | 'FULFILMENT'} self={u.id === session.user.id} />
                </td>
              </tr>
            ))}
            {staff.length === 0 ? <EmptyRow colSpan={3}>No staff accounts.</EmptyRow> : null}
          </tbody>
        </table>
      </div>

      <section className="glass rounded-2xl p-5">
        <h2 className="font-semibold mb-3">Recent role changes</h2>
        {changes.length === 0 ? (
          <p className="text-sm text-white/35">No role changes yet.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {changes.map((c) => {
              let m: { email?: string; from?: string; to?: string } = {}
              try {
                m = c.metadata ? JSON.parse(c.metadata) : {}
              } catch {}
              return (
                <li key={c.id} className="text-white/60">
                  <span className="text-white/35">{fmtDateTime(c.createdAt)}</span> · {m.email ?? 'an account'}: {m.from} → <span className="text-white">{m.to}</span>
                  {c.userEmail ? <span className="text-white/35"> by {c.userEmail}</span> : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
