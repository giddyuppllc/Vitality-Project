import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { fmtHm } from '@/lib/vip/coaching/slots'
import { CoachForm, CoachingSubNav, WEEKDAYS } from '@/components/admin/vip/coaching-forms'

export const dynamic = 'force-dynamic'

/** Coaches and a summary of their weekly hours. */
export default async function AdminCoachesPage() {
  await requireAdminPage()
  const [coaches, windows] = await Promise.all([
    prisma.vipCoachingCoach.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.vipCoachingWindow.findMany({ orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] }),
  ])
  return (
    <div>
      <CoachingSubNav />
      <div className="grid gap-6 lg:grid-cols-[1fr_26rem]">
        <section className="glass min-w-0 rounded-2xl p-5">
          <h2 className="font-semibold">Coaches</h2>
          <p className="mb-4 mt-1 text-sm text-white/40">Members pick a coach, then one of the open times. Open a coach to set weekly hours, extra times and days off.</p>
          {coaches.length === 0 ? (
            <p className="text-sm text-white/40">No coaches yet. Add the first one with the form.</p>
          ) : (
            <ul className="divide-y divide-white/5" data-testid="coach-list">
              {coaches.map((c) => {
                const mine = windows.filter((w) => w.coachId === c.id)
                return (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {c.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- admin-entered photo
                        <img src={c.photoUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-sm font-semibold">{c.name.slice(0, 1)}</span>
                      )}
                      <div className="min-w-0">
                        <Link href={`/admin/vip/coaching/coaches/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                        <p className="text-xs text-white/40">
                          {c.active ? 'Taking bookings' : 'Off'} · {c.slotMinutes}-minute calls ·{' '}
                          {mine.length === 0 ? 'no weekly hours yet' : mine.map((w) => `${WEEKDAYS[w.weekday].slice(0, 3)} ${fmtHm(w.startMinute)}–${fmtHm(w.endMinute)}`).join(', ')}
                        </p>
                      </div>
                    </div>
                    <Link href={`/admin/vip/coaching/coaches/${c.id}`} className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10">Availability</Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        <CoachForm suggest={coaches.length === 0 ? { name: 'Kevin Bay', headline: 'World-Class Performance Trainer to Professional Athletes | Health & Lifestyle Coach for Those Ready to Change Their Lives' } : undefined} />
      </div>
    </div>
  )
}
