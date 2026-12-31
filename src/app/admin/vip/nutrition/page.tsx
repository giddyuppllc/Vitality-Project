import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { getNutritionTiers } from '@/lib/vip/nutrition/access'
import { memberCards } from '@/lib/vip/nutrition/admin-view'
import { NutritionAdminNav, NutritionTiersForm } from '@/components/admin/vip/nutrition-forms'
import { adminInput } from '@/components/admin/vip/admin-vip-ui'
import { TierName } from '@/components/tier-labels'
import type { TierKey } from '@/lib/membership-tiers'

export const dynamic = 'force-dynamic'

/** Nutrition — overview, which levels get it, members with plans, find a member. */
export default async function AdminVipNutritionPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdminPage()
  const { q: rawQ } = await searchParams
  const q = rawQ?.trim().slice(0, 80) ?? ''
  const weekAgo = new Date(Date.now() - 7 * 86400e3)
  const [tiers, foods, meals, templates, newIntakes, inProgress, activePlans, loggers, plans, found] = await Promise.all([
    getNutritionTiers(),
    prisma.vipNutritionFood.count({ where: { ownerId: null } }),
    prisma.vipNutritionMeal.count(),
    prisma.vipNutritionPlan.count({ where: { kind: 'TEMPLATE' } }),
    prisma.vipNutritionIntake.count({ where: { status: 'NEW' } }),
    prisma.vipNutritionIntake.count({ where: { status: 'IN_PROGRESS' } }),
    prisma.vipNutritionPlan.count({ where: { kind: 'MEMBER', active: true } }),
    prisma.vipNutritionEntry.groupBy({ by: ['userId'], where: { createdAt: { gte: weekAgo } } }),
    prisma.vipNutritionPlan.findMany({ where: { kind: 'MEMBER', active: true }, orderBy: { updatedAt: 'desc' }, take: 200 }),
    q
      ? prisma.user.findMany({
          where: { OR: [{ email: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }, { vipProfile: { displayName: { contains: q, mode: 'insensitive' } } }] },
          select: { id: true },
          take: 25,
        })
      : Promise.resolve([] as { id: string }[]),
  ])
  const cards = await memberCards([...plans.map((p) => p.userId!), ...found.map((u) => u.id)])
  const stats = [
    { label: 'New intakes', value: newIntakes, href: '/admin/vip/nutrition/intakes?status=NEW' },
    { label: 'In progress', value: inProgress, href: '/admin/vip/nutrition/intakes?status=IN_PROGRESS' },
    { label: 'Members on a plan', value: activePlans },
    { label: 'Members logging (7 days)', value: loggers.length },
    { label: 'Library foods', value: foods, href: '/admin/vip/nutrition/foods' },
    { label: 'Meal templates', value: meals, href: '/admin/vip/nutrition/meals' },
    { label: 'Plan templates', value: templates, href: '/admin/vip/nutrition/templates' },
  ]
  return (
    <div>
      <NutritionAdminNav />
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <section className="space-y-5">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map((s) => {
              const inner = (
                <>
                  <p className="text-2xl font-bold">{s.value.toLocaleString('en-US')}</p>
                  <p className="mt-0.5 text-xs text-white/50">{s.label}</p>
                </>
              )
              return <li key={s.label}>{s.href ? <Link href={s.href} className="glass block rounded-2xl p-4 hover:bg-white/[0.06]">{inner}</Link> : <div className="glass rounded-2xl p-4">{inner}</div>}</li>
            })}
          </ul>

          <div className="glass rounded-2xl p-5">
            <h2 className="mb-3 font-semibold">Find a member</h2>
            <form className="flex gap-2" action="/admin/vip/nutrition">
              <input name="q" defaultValue={q} placeholder="Name or email" className={adminInput} aria-label="Search members" />
              <button className="rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">Search</button>
            </form>
            {q && (
              <ul className="mt-3 divide-y divide-white/5 text-sm">
                {found.length === 0 && <li className="py-2 text-white/50">No members match.</li>}
                {found.map((u) => {
                  const c = cards.get(u.id)!
                  return (
                    <li key={u.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0 truncate">
                        {c.name} <span className="text-white/40">{c.email}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span className="text-xs text-white/50">{c.tier === 'NONE' ? 'No membership' : <TierName tier={c.tier as TierKey} />}</span>
                        <Link href={`/admin/vip/nutrition/members/${u.id}`} className="text-brand-300 hover:text-brand-200">
                          Coach view →
                        </Link>
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="glass rounded-2xl p-5">
            <h2 className="mb-3 font-semibold">Members on a plan</h2>
            {plans.length === 0 ? (
              <p className="text-sm text-white/50">No member has a plan yet. Open a member&apos;s coach view (search above, or from the intake queue) to build one.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-white/45">
                    <th className="py-1.5 font-medium">Member</th>
                    <th className="py-1.5 font-medium">Plan</th>
                    <th className="py-1.5 font-medium">Targets</th>
                    <th className="py-1.5 font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {plans.map((p) => {
                    const c = cards.get(p.userId!)
                    return (
                      <tr key={p.id}>
                        <td className="py-2">
                          <Link href={`/admin/vip/nutrition/members/${p.userId}`} className="text-brand-300 hover:text-brand-200">
                            {c?.name ?? 'Member'}
                          </Link>
                        </td>
                        <td className="py-2 text-white/70">
                          {p.title} <span className="text-white/40">v{p.version}</span>
                        </td>
                        <td className="py-2 tabular-nums text-white/60">
                          {p.kcal} kcal · P {p.protein}
                        </td>
                        <td className="py-2 text-white/50">{p.updatedAt.toISOString().slice(0, 10)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
        <aside className="space-y-4">
          <NutritionTiersForm tiers={tiers} />
          <div className="glass rounded-2xl p-5 text-sm leading-relaxed text-white/60">
            <h2 className="mb-2 font-semibold text-white">How it fits together</h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>Members send an <strong className="text-white/80">intake</strong>; it lands in the queue.</li>
              <li>From the member&apos;s <strong className="text-white/80">coach view</strong>, build a plan or apply a plan template. Each save is a new version; older ones stay in the history.</li>
              <li>The <strong className="text-white/80">food library</strong> and <strong className="text-white/80">meal templates</strong> are what members search when they log. Members can also add their own private foods.</li>
              <li>Mark the intake <strong className="text-white/80">delivered</strong> to tell the member their plan is ready (Notifications: “Nutrition plan ready”).</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  )
}
