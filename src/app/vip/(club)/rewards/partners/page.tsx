import Link from 'next/link'
import { MapPin, Search, Sparkles, Store } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listPartnerNetwork } from '@/lib/vip/partner-network'
import { REWARDS_COPY as C } from '@/lib/vip/rewards-copy'
import { getTierLabels } from '@/lib/tier-benefits'
import { EmptyState } from '@/components/vip/ui'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Partners' }

/**
 * Participating partners — the businesses in the Vitality network, with the
 * member pricing for the member's own level (lib/vip/partner-network.ts).
 * Featured first, then the admin's order. Search + category filter are a
 * plain GET form so they work without JavaScript.
 */
export default async function PartnersDirectoryPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string }> }) {
  const viewer = await requireVipPage('member')
  const sp = await searchParams
  const q = (sp.q ?? '').slice(0, 100)
  const category = (sp.category ?? '').slice(0, 80)
  const [{ partners, categories }, labels] = await Promise.all([listPartnerNetwork(viewer.accessTier, { q, category }), getTierLabels()])
  const filtering = !!(q || category)
  return (
    <div>
      <h2 className="text-lg font-semibold">{C.partnersTitle}</h2>
      <p className="mb-4 mt-1 max-w-2xl text-sm text-white/60">
        Participating partners give members {labels[viewer.accessTier] ?? 'member'} level pricing. Open a partner for your offer and code, and show your member card when you pay to earn points.
      </p>

      {(categories.length > 0 || partners.length > 0 || filtering) && (
        <form method="get" className="mb-5 flex flex-col gap-2 sm:flex-row" role="search" aria-label="Search partners">
          <label className="relative flex-1">
            <span className="sr-only">Search partners</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden="true" />
            <input
              name="q"
              defaultValue={q}
              maxLength={100}
              placeholder="Search partners"
              className="vip-focus min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.05] pl-9 pr-3 text-sm text-white placeholder:text-white/40"
            />
          </label>
          {categories.length > 0 && (
            <label>
              <span className="sr-only">Category</span>
              <select name="category" defaultValue={category} className="vip-focus min-h-[44px] w-full rounded-xl border border-white/10 bg-[#141414] px-3 text-sm text-white sm:w-48">
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit" className="vip-focus min-h-[44px] rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">
            Search
          </button>
          {filtering && (
            <Link href="/rewards/partners" className="vip-focus inline-flex min-h-[44px] items-center justify-center rounded-xl px-3 text-sm text-white/60 hover:text-white">
              Clear
            </Link>
          )}
        </form>
      )}

      {partners.length === 0 ? (
        filtering ? (
          <EmptyState title="No partners match.">Try another word or category.</EmptyState>
        ) : (
          <EmptyState title={C.partnersEmpty.title}>{C.partnersEmpty.body}</EmptyState>
        )
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2" data-testid="partner-directory">
          {partners.map((p) => (
            <li key={p.id}>
              <Link
                href={`/rewards/partners/${p.slug}`}
                className="vip-surface vip-focus group flex h-full flex-col overflow-hidden transition hover:border-white/20"
              >
                {p.coverUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- admin-set cover (members-only media or https)
                  <img src={p.coverUrl} alt="" className="h-32 w-full object-cover" loading="lazy" />
                )}
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.06]">
                      {p.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- admin-set logo
                        <img src={p.logoUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <Store className="h-5 w-5 text-brand-200" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold group-hover:text-brand-100">{p.name}</h3>
                      {p.category && <p className="text-xs text-white/55">{p.category}</p>}
                    </div>
                    {p.featured && (
                      <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300/30 bg-amber-300/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
                        <Sparkles className="h-3 w-3" aria-hidden="true" /> Featured
                      </span>
                    )}
                  </div>
                  {(p.tagline || p.description) && <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-white/65">{p.tagline || p.description}</p>}
                  <ul className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
                    {p.myHeadline && (
                      <li className="rounded-full border border-brand-300/30 bg-brand-500/15 px-2.5 py-0.5 text-brand-100" data-testid="my-headline">
                        {p.myHeadline}
                        {p.offerCount > 1 ? ` + ${p.offerCount - 1} more` : ''}
                      </li>
                    )}
                    {!p.myHeadline && p.upsell && <li className="rounded-full border border-amber-300/30 px-2.5 py-0.5 text-amber-100">Pricing at higher levels</li>}
                    {p.earnPointsPerDollar > 0 && (
                      <li className="rounded-full border border-emerald-300/30 bg-emerald-300/10 px-2.5 py-0.5 text-emerald-100">Earn {p.earnPointsPerDollar} pts per $1</li>
                    )}
                    {p.allowRedemption && <li className="rounded-full border border-white/10 px-2.5 py-0.5 text-white/65">Spend points here</li>}
                  </ul>
                  {p.location && (
                    <p className="mt-auto flex items-start gap-1.5 pt-3 text-xs text-white/55">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {p.location}
                    </p>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
