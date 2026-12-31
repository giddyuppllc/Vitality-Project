import { requireVipPage } from '@/lib/vip/page-gate'
import { nutritionAccess } from '@/lib/vip/nutrition/access'
import { latestIntake } from '@/lib/vip/nutrition/intake'
import { PageHeader } from '@/components/vip/ui'
import { FitnessTabs } from '@/components/vip/fitness/tabs'
import { NutritionNote, NutritionSubNav, NutritionUpgradeCard } from '@/components/vip/nutrition/bits'
import { IntakeForm } from '@/components/vip/nutrition/forms'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Nutrition intake' }

const STATUS: Record<string, string> = {
  NEW: 'Sent. Your coach hasn’t opened it yet, so you can still change it below.',
  IN_PROGRESS: 'Your coach is working on your plan.',
  DELIVERED: 'Your plan is ready. If your goals or routine change, send a new intake below.',
}

export default async function NutritionIntakePage() {
  const viewer = await requireVipPage('member')
  const access = await nutritionAccess(viewer)
  const header = <PageHeader art={art('hdr-lifestyle')} title="Nutrition intake" intro="Tell your coach about your goals, routine and food preferences." />
  if (!access.open) {
    return (
      <div className="mx-auto max-w-3xl">
        {header}
        <FitnessTabs />
        <NutritionUpgradeCard lowest={access.lowest} />
      </div>
    )
  }
  const intake = await latestIntake(viewer.userId)
  const editable = !intake || intake.status === 'NEW'
  return (
    <div className="mx-auto max-w-3xl">
      {header}
      <FitnessTabs />
      <NutritionSubNav current="/nutrition/intake" />
      {intake && (
        <p role="status" className="mb-4 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/75">
          {STATUS[intake.status] ?? STATUS.NEW}
        </p>
      )}
      <section className="vip-surface-strong p-5">
        <IntakeForm key={editable ? (intake?.id ?? 'new') : 'fresh'} initial={editable ? intake : null} />
      </section>
      <NutritionNote />
    </div>
  )
}
