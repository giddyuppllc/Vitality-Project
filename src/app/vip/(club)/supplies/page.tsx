import Link from 'next/link'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { AFFILIATE_DISCLOSURE, SUPPLIES_COPY, groupSupplies, listActiveSupplies } from '@/lib/vip/supplies'
import { EmptyState, PageHeader } from '@/components/vip/ui'
import { SupplyCard } from '@/components/vip/supplies/supply-card'
import { HYGIENE_HUB } from '@/lib/research-hygiene'
import { getTierBenefits } from '@/lib/tier-benefits'
import { PAID_TIERS, joinNames, tierShortName } from '@/lib/membership-tiers'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Supplies' }

/**
 * Sanitary & research supplies — members only (owner request 2026-12-17).
 * Admin-managed list (/admin/vip/supplies) of lab-hygiene and sharps-disposal
 * supplies with the owner's Amazon affiliate links. Not community content, so
 * a community-suspended member still sees it.
 */
export default async function SuppliesPage() {
  const [, items, tiers] = await Promise.all([requireVipPage('member'), listActiveSupplies(), getTierBenefits()])
  // Which tiers include free BAC water + syringes — from the live tier settings.
  const freebieTiers = PAID_TIERS.filter((t) => tiers[t].freeBacAndSyringes).map((t) => tierShortName(t, tiers[t].label))
  const groups = groupSupplies(items)
  const C = SUPPLIES_COPY

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={C.title} intro={C.intro} />
      {freebieTiers.length > 0 && <p className="-mt-2 mb-5 text-sm text-[#ead7a8]" data-testid="member-freebies">{C.memberFreebies(joinNames(freebieTiers))}</p>}

      <aside className="vip-surface mb-6 flex gap-3.5 border-amber-300/20 p-5" aria-labelledby="supplies-notice" data-testid="ruo-notice">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-200" aria-hidden="true" />
        <div>
          <h2 id="supplies-notice" className="text-sm font-semibold text-amber-100">{C.notice.title}</h2>
          <ul className="mt-1.5 space-y-1 text-sm leading-relaxed text-white/70">
            {C.notice.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      </aside>

      {groups.length === 0 ? (
        <EmptyState title={C.empty} />
      ) : (
        <div className="space-y-10">
          <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden" aria-label="Supply categories">
            {groups.map((g) => (
              <a
                key={g.key}
                href={`#${g.key.toLowerCase()}`}
                className="vip-focus inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3.5 text-sm font-medium text-white/75 hover:bg-white/[0.05]"
              >
                {g.label} <span className="text-xs text-white/50">{g.items.length}</span>
              </a>
            ))}
          </nav>
          {groups.map((g) => (
            <section key={g.key} id={g.key.toLowerCase()} aria-labelledby={`h-${g.key}`} className="scroll-mt-24">
              <h2 id={`h-${g.key}`} className="text-lg font-bold">{g.label}</h2>
              {g.blurb && <p className="mt-0.5 text-sm text-white/55">{g.blurb}</p>}
              <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {g.items.map((it) => (
                  <li key={it.id}>
                    <SupplyCard item={it} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="mt-10 flex flex-col gap-3 border-t border-white/[0.07] pt-6 sm:flex-row sm:items-center sm:justify-between">
        <Link href={HYGIENE_HUB.path} className="vip-focus inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-brand-300 hover:text-brand-200">
          {C.learn} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <p className="text-xs text-white/50">{AFFILIATE_DISCLOSURE}</p>
      </div>
    </div>
  )
}
