import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { listLibraryFoods } from '@/lib/vip/nutrition/foods'
import { DangerButton, FoodForm, FoodImport, NutritionAdminNav } from '@/components/admin/vip/nutrition-forms'
import { adminInput } from '@/components/admin/vip/admin-vip-ui'

export const dynamic = 'force-dynamic'

/** The team's food library — CRUD, CSV import/export. */
export default async function AdminNutritionFoodsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdminPage()
  const { q: raw } = await searchParams
  const q = raw?.trim().slice(0, 80) ?? ''
  const [foods, total, ownCount] = await Promise.all([listLibraryFoods(q, 500), prisma.vipNutritionFood.count({ where: { ownerId: null } }), prisma.vipNutritionFood.count({ where: { ownerId: { not: null } } })])
  return (
    <div>
      <NutritionAdminNav />
      <div className="grid gap-6 lg:grid-cols-[1fr_26rem]">
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <form className="flex flex-1 gap-2" action="/admin/vip/nutrition/foods">
              <input name="q" defaultValue={q} placeholder="Search name, brand or tag" className={adminInput} aria-label="Search foods" />
              <button className="rounded-xl bg-white/10 px-4 text-sm text-white hover:bg-white/15">Search</button>
            </form>
            <a href="/api/admin/vip/nutrition/foods?format=csv" className="rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10">
              Export CSV
            </a>
          </div>
          <p className="text-xs text-white/45">
            {total.toLocaleString('en-US')} library foods{q ? `, ${foods.length} matching` : ''}. Members have also added {ownCount.toLocaleString('en-US')} private foods of their own (only they see those).
          </p>
          {foods.length === 0 ? (
            <div className="glass rounded-2xl p-6 text-sm text-white/55">{q ? 'No foods match.' : 'The library is empty. Add a food or import a CSV.'}</div>
          ) : (
            <ul className="space-y-2">
              {foods.map((f) => (
                <li key={f.id} className="glass flex flex-wrap items-start justify-between gap-2 rounded-xl p-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {f.name} {f.brand && <span className="text-sm font-normal text-white/50">{f.brand}</span>}
                      {!f.published && <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase text-white/60">Hidden</span>}
                    </p>
                    <p className="text-xs tabular-nums text-white/55">
                      {f.servingSize} {f.servingUnit} · {f.kcal} kcal · P {f.protein} · C {f.carbs} · F {f.fat}
                      {f.fiber != null ? ` · fiber ${f.fiber}` : ''}
                      {f.tags.length ? ` · ${f.tags.join(', ')}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <DangerButton url="/api/admin/vip/nutrition/foods" body={{ op: 'food.delete', id: f.id }} text="Delete" confirmText={`Delete ${f.name}? Members' past logs keep their numbers.`} />
                  </div>
                  <FoodForm food={f} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside className="space-y-4">
          <FoodForm />
          <FoodImport />
        </aside>
      </div>
    </div>
  )
}
