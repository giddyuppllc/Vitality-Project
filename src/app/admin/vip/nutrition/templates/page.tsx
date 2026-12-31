import { requireAdminPage } from '@/lib/vip/page-gate'
import { listTemplates, planMeals } from '@/lib/vip/nutrition/plans'
import { planPickOptions, planValues } from '@/lib/vip/nutrition/pick-options'
import { DangerButton, NutritionAdminNav, PlanEditor } from '@/components/admin/vip/nutrition-forms'

export const dynamic = 'force-dynamic'

/** Plan templates — reusable starting points the coach clones to a member. */
export default async function AdminNutritionTemplatesPage() {
  await requireAdminPage()
  const [templates, options] = await Promise.all([listTemplates(), planPickOptions()])
  return (
    <div>
      <NutritionAdminNav />
      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <section className="space-y-3">
          {templates.length === 0 ? (
            <div className="glass rounded-2xl p-6 text-sm text-white/55">No plan templates yet. A template holds targets, a meal structure and notes you can apply to any member as their starting plan.</div>
          ) : (
            templates.map((t) => (
              <div key={t.id} className="glass space-y-2 rounded-2xl p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{t.title}</p>
                    <p className="text-xs tabular-nums text-white/55">
                      {t.kcal} kcal · P {t.protein} · C {t.carbs} · F {t.fat}
                      {t.trainingTargets ? ` · training ${t.trainingKcal ?? t.kcal} kcal` : ''} · {planMeals(t).length} meals
                    </p>
                  </div>
                  <DangerButton url="/api/admin/vip/nutrition/plans" body={{ op: 'template.delete', id: t.id }} text="Delete" confirmText={`Delete the template ${t.title}? Members' plans made from it are not affected.`} />
                </div>
                <PlanEditor mode="template" templateId={t.id} initial={planValues(t)} options={options} />
              </div>
            ))
          )}
        </section>
        <aside>
          <PlanEditor mode="template" options={options} />
        </aside>
      </div>
    </div>
  )
}
