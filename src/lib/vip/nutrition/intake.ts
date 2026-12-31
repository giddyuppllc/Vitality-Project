import type { VipNutritionIntake } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { adminIds, notify } from '@/lib/vip/notification-center'
import { globalUrl, vipUrl } from '@/lib/vip/links'
import { NutritionError } from './foods'
import type { IntakeInput, IntakeStatus } from './schemas'

/**
 * The nutrition intake form → the coach's queue (NEW → IN_PROGRESS → DELIVERED).
 * A member edits their latest intake while it is still NEW; once the coach
 * has started on it, a new submission opens a fresh intake.
 *
 * Notifications (lib/vip/notification-types.ts, both new so their emails start
 * OFF): `admin.nutrition_intake` to the team, `nutrition.plan_ready` to the member.
 */

export async function latestIntake(userId: string): Promise<VipNutritionIntake | null> {
  return prisma.vipNutritionIntake.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } })
}

export async function submitIntake(userId: string, memberName: string, d: IntakeInput): Promise<{ intake: VipNutritionIntake; created: boolean }> {
  const data = {
    goals: d.goals,
    preferences: d.preferences || null,
    dislikes: d.dislikes || null,
    allergies: d.allergies || null,
    mealsPerDay: d.mealsPerDay ?? null,
    schedule: d.schedule || null,
    notes: d.notes || null,
  }
  const last = await latestIntake(userId)
  if (last && last.status === 'NEW') {
    return { intake: await prisma.vipNutritionIntake.update({ where: { id: last.id }, data }), created: false }
  }
  const intake = await prisma.vipNutritionIntake.create({ data: { ...data, userId } })
  const href = globalUrl(`/admin/vip/nutrition/members/${userId}`)
  for (const adminId of await adminIds()) {
    await notify({
      type: 'admin.nutrition_intake',
      userId: adminId,
      scope: intake.id,
      inApp: { title: 'New nutrition intake', body: `From ${memberName}.`, href },
      email: () => ({
        subject: `New nutrition intake: ${memberName}`,
        heading: 'A member sent a nutrition intake.',
        paragraphs: [`${memberName} filled in the nutrition intake form. Build their plan from the coach view.`],
        cta: { label: 'Open the coach view', href },
      }),
    })
  }
  return { intake, created: true }
}

export async function listIntakes(status?: IntakeStatus, take = 200): Promise<VipNutritionIntake[]> {
  return prisma.vipNutritionIntake.findMany({ where: status ? { status } : {}, orderBy: { createdAt: status === 'DELIVERED' ? 'desc' : 'asc' }, take })
}

export async function updateIntake(id: string, d: { status?: IntakeStatus; adminNotes?: string | null }): Promise<VipNutritionIntake> {
  const prev = await prisma.vipNutritionIntake.findUnique({ where: { id } })
  if (!prev) throw new NutritionError('Not found', 404)
  const data: Partial<VipNutritionIntake> = {}
  if (d.adminNotes !== undefined) data.adminNotes = d.adminNotes?.trim() || null
  if (d.status) {
    data.status = d.status
    if (d.status === 'DELIVERED') {
      data.deliveredAt = prev.deliveredAt ?? new Date()
      const plan = await prisma.vipNutritionPlan.findFirst({ where: { kind: 'MEMBER', userId: prev.userId, active: true }, select: { id: true } })
      data.planId = plan?.id ?? prev.planId
    }
  }
  const intake = await prisma.vipNutritionIntake.update({ where: { id }, data })
  if (d.status === 'DELIVERED' && prev.status !== 'DELIVERED') {
    const href = '/nutrition/plan'
    await notify({
      type: 'nutrition.plan_ready',
      userId: prev.userId,
      scope: intake.id,
      inApp: { title: 'Your nutrition plan is ready', body: 'Your coach set up your plan and daily targets.', href },
      email: () => ({
        subject: 'Your nutrition plan is ready',
        heading: 'Your nutrition plan is ready.',
        paragraphs: ['Your coach set up your plan and daily targets in the Clubhouse. Open it to see your meals and start logging.'],
        cta: { label: 'Open my plan', href: vipUrl(href) },
      }),
    })
  }
  return intake
}
