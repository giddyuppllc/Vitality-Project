import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getCoachingSettings } from '@/lib/vip/coaching/settings'
import { CoachingSettingsForm, CoachingSubNav } from '@/components/admin/vip/coaching-forms'

export const dynamic = 'force-dynamic'

/** Per-level coaching allowances, "contact us" for extra calls, custom-program eligibility, member-facing text. */
export default async function AdminCoachingSettingsPage() {
  await requireAdminPage()
  const s = await getCoachingSettings()
  return (
    <div>
      <CoachingSubNav />
      <CoachingSettingsForm settings={{ allowance: s.allowance, extraContact: s.extraContact, program: s.program, copy: s.copy }} />
      <p className="mt-4 text-xs text-white/30">Time zone for calls: {s.timeZone} — <Link href="/admin/vip/rewards" className="text-brand-300 hover:underline">change in Clubhouse settings</Link>. Booking notice, cutoff, call length and buffer are set per coach.</p>
    </div>
  )
}
