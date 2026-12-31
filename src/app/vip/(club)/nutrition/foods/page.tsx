import { requireVipPage } from '@/lib/vip/page-gate'
import { nutritionAccess } from '@/lib/vip/nutrition/access'
import { foodView, listOwnFoods, MEMBER_FOODS_MAX } from '@/lib/vip/nutrition/foods'
import { PageHeader } from '@/components/vip/ui'
import { FitnessTabs } from '@/components/vip/fitness/tabs'
import { SectionTitle } from '@/components/vip/fitness/bits'
import { NutritionNote, NutritionSubNav, NutritionUpgradeCard } from '@/components/vip/nutrition/bits'
import { OwnFoodForm, OwnFoodRow } from '@/components/vip/nutrition/forms'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'My foods' }

export default async function MyFoodsPage() {
  const viewer = await requireVipPage('member')
  const access = await nutritionAccess(viewer)
  const header = <PageHeader art={art('hdr-lifestyle')} title="My foods" intro="Foods you add here are private to you and show up first when you search." />
  if (!access.open) {
    return (
      <div className="mx-auto max-w-3xl">
        {header}
        <FitnessTabs />
        <NutritionUpgradeCard lowest={access.lowest} />
      </div>
    )
  }
  const foods = (await listOwnFoods(viewer.userId)).map(foodView)
  return (
    <div className="mx-auto max-w-3xl">
      {header}
      <FitnessTabs />
      <NutritionSubNav current="/nutrition/foods" />
      <section className="vip-surface-strong p-5">
        <h2 className="mb-3 text-lg font-semibold">Add a food</h2>
        <p className="mb-4 text-sm text-white/60">Enter the numbers for one serving, from the label or your own recipe.</p>
        <OwnFoodForm />
      </section>
      <SectionTitle>
        Saved foods <span className="text-sm font-normal text-white/50">({foods.length}/{MEMBER_FOODS_MAX})</span>
      </SectionTitle>
      <section className="vip-surface px-5">
        {foods.length === 0 ? (
          <p className="py-5 text-sm text-white/60">No foods of your own yet.</p>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {foods.map((f) => (
              <OwnFoodRow key={f.id} food={f} />
            ))}
          </ul>
        )}
      </section>
      <NutritionNote />
    </div>
  )
}
