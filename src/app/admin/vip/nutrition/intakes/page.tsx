import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { listIntakes } from '@/lib/vip/nutrition/intake'
import { memberCards } from '@/lib/vip/nutrition/admin-view'
import { INTAKE_STATUSES, type IntakeStatus } from '@/lib/vip/nutrition/schemas'
import { IntakeControls, NutritionAdminNav } from '@/components/admin/vip/nutrition-forms'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const LABEL: Record<IntakeStatus, string> = { NEW: 'New', IN_PROGRESS: 'In progress', DELIVERED: 'Delivered' }

/** The intake queue: new → in progress → delivered. */
export default async function AdminNutritionIntakesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdminPage()
  const { status: raw } = await searchParams
  const status: IntakeStatus = (INTAKE_STATUSES as readonly string[]).includes(raw ?? '') ? (raw as IntakeStatus) : 'NEW'
  const intakes = await listIntakes(status)
  const cards = await memberCards(intakes.map((i) => i.userId))
  return (
    <div>
      <NutritionAdminNav />
      <nav className="mb-4 flex gap-1.5" aria-label="Intake status">
        {INTAKE_STATUSES.map((s) => (
          <Link key={s} href={`/admin/vip/nutrition/intakes?status=${s}`} aria-current={s === status ? 'page' : undefined} className={cn('rounded-lg px-3 py-1.5 text-sm', s === status ? 'bg-white/10 text-white' : 'text-white/55 hover:text-white')}>
            {LABEL[s]}
          </Link>
        ))}
      </nav>
      {intakes.length === 0 ? (
        <div className="glass rounded-2xl p-6 text-sm text-white/55">Nothing {LABEL[status].toLowerCase()}.</div>
      ) : (
        <ul className="space-y-3">
          {intakes.map((i) => {
            const c = cards.get(i.userId)
            const rows: [string, string | null][] = [
              ['Goals', i.goals],
              ['Enjoys', i.preferences],
              ['Avoids', i.dislikes],
              ['Allergies / intolerances', i.allergies],
              ['Meals a day', i.mealsPerDay ? String(i.mealsPerDay) : null],
              ['Typical day', i.schedule],
              ['Anything else', i.notes],
            ]
            return (
              <li key={i.id} className="glass grid gap-4 rounded-2xl p-5 lg:grid-cols-[1fr_18rem]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={`/admin/vip/nutrition/members/${i.userId}`} className="font-semibold text-brand-300 hover:text-brand-200">
                      {c?.name ?? 'Member'} →
                    </Link>
                    <span className="text-xs text-white/45">Sent {i.createdAt.toISOString().slice(0, 10)}</span>
                  </div>
                  <dl className="mt-3 grid gap-2 text-sm">
                    {rows
                      .filter(([, v]) => v)
                      .map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-xs text-white/45">{k}</dt>
                          <dd className="whitespace-pre-line text-white/80">{v}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
                <IntakeControls id={i.id} status={i.status} adminNotes={i.adminNotes} />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
