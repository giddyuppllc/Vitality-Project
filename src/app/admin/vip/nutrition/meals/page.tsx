import { requireAdminPage } from '@/lib/vip/page-gate'
import { listLibraryFoods, listMeals } from '@/lib/vip/nutrition/foods'
import { DangerButton, MealForm, NutritionAdminNav } from '@/components/admin/vip/nutrition-forms'

export const dynamic = 'force-dynamic'

/** Meal templates (recipes): foods × servings, macros computed. */
export default async function AdminNutritionMealsPage() {
  await requireAdminPage()
  const [meals, foods] = await Promise.all([listMeals(), listLibraryFoods(undefined, 5000)])
  const options = foods.map((f) => ({ id: f.id, name: f.name, brand: f.brand, servingSize: f.servingSize, servingUnit: f.servingUnit, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat }))
  return (
    <div>
      <NutritionAdminNav />
      <div className="grid gap-6 lg:grid-cols-[1fr_30rem]">
        <section>
          {meals.length === 0 ? (
            <div className="glass rounded-2xl p-6 text-sm text-white/55">No meal templates yet. Build one from library foods.</div>
          ) : (
            <ul className="space-y-2">
              {meals.map((m) => (
                <li key={m.id} className="glass flex flex-wrap items-start justify-between gap-2 rounded-xl p-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {m.name}
                      {!m.published && <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase text-white/60">Hidden</span>}
                    </p>
                    <p className="text-xs tabular-nums text-white/55">
                      {m.macros.kcal} kcal · P {m.macros.protein} · C {m.macros.carbs} · F {m.macros.fat} · {m.items.length} foods{m.tags.length ? ` · ${m.tags.join(', ')}` : ''}
                    </p>
                    <p className="mt-1 text-xs text-white/45">{m.items.map((i) => `${i.quantity} × ${i.food.name}`).join(', ')}</p>
                  </div>
                  <DangerButton url="/api/admin/vip/nutrition/meals" body={{ op: 'meal.delete', id: m.id }} text="Delete" confirmText={`Delete ${m.name}? Members' past logs keep their numbers.`} />
                  <MealForm meal={{ id: m.id, name: m.name, description: m.description, tags: m.tags, published: m.published, sortOrder: m.sortOrder, items: m.items.map((i) => ({ foodId: i.foodId, quantity: i.quantity })) }} foods={options} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside>
          <MealForm foods={options} />
        </aside>
      </div>
    </div>
  )
}
