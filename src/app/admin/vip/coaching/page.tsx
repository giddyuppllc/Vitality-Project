import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { getTierLabels } from '@/lib/tier-benefits'
import { listAdminBookings, type AdminBookingFilter } from '@/lib/vip/coaching/bookings'
import { getCoachingSettings } from '@/lib/vip/coaching/settings'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'
import { AdminBookForm, CoachingSubNav } from '@/components/admin/vip/coaching-forms'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const API = '/api/admin/vip/coaching/bookings'
const FILTERS: Array<{ key: AdminBookingFilter; label: string }> = [
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'pending', label: 'Waiting to confirm' },
  { key: 'past', label: 'Past' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'all', label: 'All' },
]
const STATUS_LABEL: Record<string, string> = { PENDING: 'Waiting to confirm', CONFIRMED: 'Confirmed', COMPLETED: 'Completed', NO_SHOW: 'No-show', CANCELLED: 'Cancelled' }

/** Coaching calls — every booking, by day (lib/vip/coaching/bookings.ts). */
export default async function AdminCoachingPage({ searchParams }: { searchParams?: Promise<{ filter?: string; coach?: string }> } = {}) {
  await requireAdminPage()
  const sp = (await searchParams) ?? {}
  const filter: AdminBookingFilter = FILTERS.some((f) => f.key === sp.filter) ? (sp.filter as AdminBookingFilter) : 'upcoming'
  const coachId = sp.coach || undefined
  const [bookings, coaches, settings, names, pending] = await Promise.all([
    listAdminBookings({ filter, coachId }),
    prisma.vipCoachingCoach.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true, name: true, slotMinutes: true, active: true } }),
    getCoachingSettings(),
    getTierLabels(),
    prisma.vipCoachingBooking.count({ where: { status: 'PENDING' } }),
  ])
  const tz = settings.timeZone
  const now = new Date()
  const byDay = new Map<string, typeof bookings>()
  for (const b of bookings) {
    const day = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: tz }).format(new Date(b.startsAt))
    byDay.set(day, [...(byDay.get(day) ?? []), b])
  }
  const q = (f: string, c?: string) => {
    const p = new URLSearchParams()
    if (f !== 'upcoming') p.set('filter', f)
    if (c) p.set('coach', c)
    const s = p.toString()
    return `/admin/vip/coaching${s ? `?${s}` : ''}`
  }

  return (
    <div>
      <CoachingSubNav />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <section className="glass min-w-0 rounded-2xl p-5">
          <h2 className="font-semibold">Coaching calls</h2>
          <p className="mt-1 text-sm text-white/40">
            Times in {tz}. Monthly calls per level: {(['CLUB', 'PLUS', 'PREMIUM'] as const).map((t) => `${names[t]} ${settings.allowance[t]}`).join(' · ')} —{' '}
            <Link href="/admin/vip/coaching/settings" className="text-brand-300 hover:underline">change</Link>.
          </p>
          <nav className="mt-4 flex flex-wrap gap-1" aria-label="Filter">
            {FILTERS.map((f) => (
              <Link
                key={f.key}
                href={q(f.key, coachId)}
                aria-current={filter === f.key ? 'page' : undefined}
                className={cn('rounded-lg px-3 py-1.5 text-sm', filter === f.key ? 'bg-brand-500/20 text-white' : 'text-white/50 hover:text-white')}
              >
                {f.label}
                {f.key === 'pending' && pending > 0 ? ` (${pending})` : ''}
              </Link>
            ))}
          </nav>
          {coaches.length > 1 && (
            <nav className="mt-2 flex flex-wrap gap-1" aria-label="Coach">
              <Link href={q(filter)} className={cn('rounded-lg px-2.5 py-1 text-xs', !coachId ? 'bg-white/10 text-white' : 'text-white/50 hover:text-white')}>Every coach</Link>
              {coaches.map((c) => (
                <Link key={c.id} href={q(filter, c.id)} className={cn('rounded-lg px-2.5 py-1 text-xs', coachId === c.id ? 'bg-white/10 text-white' : 'text-white/50 hover:text-white')}>
                  {c.name}
                </Link>
              ))}
            </nav>
          )}
          {coaches.length === 0 ? (
            <p className="mt-6 text-sm text-white/40">
              No coaches yet. <Link href="/admin/vip/coaching/coaches" className="text-brand-300 hover:underline">Add the first coach</Link> and their weekly hours, and members can start booking.
            </p>
          ) : bookings.length === 0 ? (
            <p className="mt-6 text-sm text-white/30">No calls here.</p>
          ) : (
            <div className="mt-4 space-y-5" data-testid="coaching-bookings">
              {[...byDay.entries()].map(([day, rows]) => (
                <div key={day}>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-white/40">{day}</h3>
                  <ul className="mt-1 divide-y divide-white/5">
                    {rows.map((b) => (
                      <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <Link href={`/admin/vip/coaching/bookings/${b.id}`} className="min-w-0 hover:underline">
                          <p className="font-medium">
                            {new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(b.startsAt))} · {b.member.displayName}
                          </p>
                          <p className="text-xs text-white/40">
                            {b.member.email} · {b.member.tier === 'NONE' ? 'no active membership' : names[b.member.tier as 'CLUB']} · with {b.coach.name} · {STATUS_LABEL[b.status]}
                            {b.extra ? ' · extra call' : ''}
                          </p>
                          {b.agenda && <p className="mt-1 line-clamp-1 text-sm text-white/60">{b.agenda}</p>}
                        </Link>
                        <span className="flex flex-wrap gap-1">
                          {b.status === 'PENDING' && <AdminActionButton endpoint={API} tone="primary" label="Confirm" body={{ op: 'status', id: b.id, action: 'confirm' }} />}
                          {(b.status === 'PENDING' || b.status === 'CONFIRMED') && new Date(b.startsAt) <= now && (
                            <>
                              <AdminActionButton endpoint={API} label="Completed" body={{ op: 'status', id: b.id, action: 'complete' }} />
                              <AdminActionButton endpoint={API} label="No-show" body={{ op: 'status', id: b.id, action: 'no_show' }} />
                            </>
                          )}
                          {(b.status === 'PENDING' || b.status === 'CONFIRMED') && (
                            <AdminActionButton
                              endpoint={API}
                              tone="danger"
                              label="Cancel"
                              confirmText="Cancel this call? The member is told and it no longer counts toward their month."
                              prompt={{ field: 'reason', question: 'Reason the member sees (optional)' }}
                              body={{ op: 'status', id: b.id, action: 'cancel' }}
                            />
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
        <AdminBookForm coaches={coaches.filter((c) => c.active)} />
      </div>
    </div>
  )
}
