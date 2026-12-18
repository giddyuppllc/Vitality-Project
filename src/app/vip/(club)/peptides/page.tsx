import Link from 'next/link'
import { FlaskConical, Search } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { PEPTIDES, PEPTIDE_CATEGORIES, storeImage, storeOffers } from '@/lib/vip/peptides'
import { PageHeader, EmptyState } from '@/components/vip/ui'
import { ResearchDisclaimer } from '@/components/vip/peptides/research-disclaimer'
import { OfferPrice } from '@/components/vip/peptides/offer'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Peptide library' }

export default async function PeptideLibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; c?: string }> }) {
  const viewer = await requireVipPage('member')
  const { q, c } = await searchParams
  const query = typeof q === 'string' ? q.trim().slice(0, 80).toLowerCase() : ''
  const category = typeof c === 'string' && PEPTIDE_CATEGORIES.includes(c) ? c : ''
  const list = PEPTIDES.filter(
    (p) =>
      (!category || p.category === category) &&
      (!query || [p.name, ...p.alsoKnownAs, p.oneLiner, p.category].some((s) => s.toLowerCase().includes(query))),
  )
  const offers = await storeOffers(PEPTIDES.map((p) => p.slug), viewer.accessTier)
  const href = (cat: string) => {
    const sp = new URLSearchParams()
    if (query) sp.set('q', query)
    if (cat) sp.set('c', cat)
    const s = sp.toString()
    return s ? `/peptides?${s}` : '/peptides'
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Peptide library"
        intro="What each compound is, what research has studied it for, and where the evidence stands — with the published studies behind it."
      />
      <ResearchDisclaimer className="mb-5" />

      <form action="/peptides" method="get" role="search" className="mb-4">
        {category && <input type="hidden" name="c" value={category} />}
        <label className="relative block">
          <span className="sr-only">Search the peptide library</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" aria-hidden="true" />
          <input
            name="q"
            type="search"
            defaultValue={query}
            placeholder="Search by name or research area"
            className="vip-focus h-12 w-full rounded-2xl border border-white/10 bg-white/[0.05] pl-10 pr-3 text-[15px] text-white placeholder:text-white/50"
          />
        </label>
      </form>

      <nav className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" aria-label="Research areas">
        {['', ...PEPTIDE_CATEGORIES].map((cat) => (
          <Link
            key={cat || 'all'}
            href={href(cat)}
            aria-current={cat === category ? 'page' : undefined}
            className={cn(
              'vip-focus inline-flex min-h-[40px] shrink-0 items-center rounded-full border px-3.5 text-sm font-medium',
              cat === category ? 'border-brand-400/50 bg-brand-500/20 text-white' : 'border-white/10 bg-white/[0.04] text-white/70 hover:text-white',
            )}
          >
            {cat || 'All'}
          </Link>
        ))}
      </nav>

      {list.length === 0 ? (
        <EmptyState title="Nothing matches that search">Try a compound name or a research area.</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="peptide-list">
          {list.map((p) => {
            const offer = offers.get(p.slug)
            return (
              <li key={p.slug}>
                <Link href={`/peptides/${p.slug}`} className="vip-surface vip-focus flex h-full gap-4 p-4 hover:border-white/20">
                  {offer ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={storeImage(offer.image)} alt="" className="h-20 w-20 shrink-0 rounded-xl bg-black/30 object-contain" loading="lazy" />
                  ) : (
                    <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-white/[0.04]">
                      <FlaskConical className="h-7 w-7 text-white/40" aria-hidden="true" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-brand-300/80">{p.category}</span>
                    <span className="block font-bold">{p.name}</span>
                    <span className="mt-1 block text-sm leading-snug text-white/65">{p.oneLiner}</span>
                    {offer && <span className="mt-2 block"><OfferPrice offer={offer} /></span>}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
