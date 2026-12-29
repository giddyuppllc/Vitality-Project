import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierBenefits } from '@/lib/tier-benefits'
import { LEVEL_EXTRA_MAX_CHARS, LEVEL_EXTRA_MAX_LINES, LEVEL_TIERS, getLevelExtras, getLevelInclusions, getTeamLineSetting } from '@/lib/vip/levels'
import { LevelsForm } from '@/components/admin/vip/levels-forms'

export const dynamic = 'force-dynamic'

const SOURCE: Record<string, { label: string; href: string }> = {
  course: { label: 'Classroom', href: '/admin/vip/classroom' },
  series: { label: 'Events', href: '/admin/vip/events' },
  space: { label: 'Spaces', href: '/admin/vip/spaces' },
  teamline: { label: 'Team line setting', href: '#settings' },
  extra: { label: 'Extra line', href: '#settings' },
}

/**
 * What each level opens in the Clubhouse — the same list members see on the
 * landing tier cards and their membership page (lib/vip/levels.ts). Built
 * from the content itself; this page sets the Team line level and any extra
 * lines. Names, prices and store perks are edited at /admin/membership.
 */
export default async function AdminVipLevelsPage() {
  await requireAdminPage()
  const [inclusions, teamLine, extras, tiers] = await Promise.all([getLevelInclusions(), getTeamLineSetting(), getLevelExtras(), getTierBenefits()])
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-4">
        <div className="glass rounded-2xl p-5">
          <h2 className="font-semibold">What each level opens in the Clubhouse</h2>
          <p className="mt-1 text-sm text-white/40">
            Shown on the clubhouse landing’s tier cards and on each member’s membership page. Each level lists what opens at that level; higher levels also get everything below.
            Courses (published, not sold separately), monthly session series and level-gated spaces appear on their own — change them where they live. Level names, prices and
            store perks are on <Link href="/admin/membership" className="text-brand-300 hover:underline">Membership</Link>.
          </p>
        </div>
        {LEVEL_TIERS.map((t) => (
          <section key={t} className="glass rounded-2xl p-5" data-testid={`admin-level-${t}`}>
            <h3 className="font-semibold">{tiers[t].label}</h3>
            {inclusions[t].length === 0 ? (
              <p className="mt-2 text-sm text-white/30">Nothing opens at this level beyond the levels below it.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-sm">
                {inclusions[t].map((i) => (
                  <li key={`${i.kind}-${i.label}`} className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-white/80">{i.label}</span>
                    <Link href={SOURCE[i.kind].href} className="text-xs text-brand-300 hover:underline">{SOURCE[i.kind].label}</Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <div id="settings">
        <LevelsForm teamLine={teamLine} extras={extras} maxLines={LEVEL_EXTRA_MAX_LINES} maxChars={LEVEL_EXTRA_MAX_CHARS} />
      </div>
    </div>
  )
}
