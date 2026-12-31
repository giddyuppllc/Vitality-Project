import Link from 'next/link'
import Image from 'next/image'
import { Search } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { PEPTIDES, PEPTIDE_CATEGORIES, storeImage, storeOffers } from '@/lib/vip/peptides'
import { PageHeader, EmptyState } from '@/components/vip/ui'
import { ResearchDisclaimer } from '@/components/vip/peptides/research-disclaimer'
import { OfferPrice } from '@/components/vip/peptides/offer'
import { cn } from '@/lib/utils'
import { art, artForCategory, artForPeptide } from '@/lib/vip/art'
import { ArtCover } from '@/components/vip/art-image'
import { accentAt, accentStyle } from '@/lib/vip/motion'
import { publishedSynopsisProducts } from '@/lib/vip/knowledge/synopses'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Peptide library' }

export default async function PeptideLibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; c?: string }> }) {
  const viewer = await requireVipPage('member')
  const { q, c } = await searchParams
  const query = typeof q === 'string' ? q.trim().slice(0, 80).toLowerCase() : ''
  // Store products that have only an admin-written synopsis join the built-in entries.
  const extra = (await publishedSynopsisProducts())
    .filter((x) => !PEPTIDES.some((p) => p.slug === x.slug))
    .map((x) => ({ slug: x.slug, name: x.name, alsoKnownAs: [] as string[], oneLiner: x.summary, category: x.category ?? 'Research' }))
  const all = [...PEPTIDES, ...extra].sort((a, b) => a.name.localeCompare(b.name))
  const categories = [...new Set([...PEPTIDE_CATEGORIES, ...extra.map((x) => x.category)])].sort()
  const category = typeof c === 'string' && categories.includes(c) ? c : ''
  const list = all.filter(
    (p) =>
      (!category || p.category === category) &&
      (!query || [p.name, ...p.alsoKnownAs, p.oneLiner, p.category].some((s) => s.toLowerCase().includes(query))),
  )
  const offers = await storeOffers(all.map((p) => p.slug), viewer.accessTier)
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
        art={art('hdr-peptides')}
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

      <nav
        className="-mx-4 mb-6 flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 md:grid-cols-5"
        aria-label="Research areas"
      >
        {['', ...categories].map((cat, i) => {
          const on = cat === category
          return (
            <Link
              key={cat || 'all'}
              href={href(cat)}
              aria-current={on ? 'page' : undefined}
              // Each research area glows in its own accent (vip.css .vip-hue).
              style={accentStyle(accentAt(i))}
              className={cn(
                'vip-focus vip-hue group relative isolate flex h-[92px] w-[136px] shrink-0 snap-start items-end overflow-hidden rounded-2xl border p-2.5 sm:h-[104px] sm:w-auto',
                on ? 'border-brand-300/70' : 'border-white/10',
              )}
            >
              <Image
                src={(cat ? artForCategory(cat) : art('hdr-peptides')).src}
                alt=""
                fill
                sizes="(min-width: 768px) 190px, (min-width: 640px) 33vw, 136px"
                placeholder="blur"
                className={cn(
                  '-z-10 object-cover transition-transform duration-700 ease-out group-hover:scale-[1.06] motion-reduce:transition-none motion-reduce:group-hover:scale-100',
                  !on && category && 'opacity-60',
                )}
              />
              <span className="absolute inset-0 -z-10 bg-gradient-to-t from-[#070b14]/95 via-[#070b14]/45 to-[#070b14]/5" aria-hidden="true" />
              <span className={cn('vip-hue-label text-[13px] font-semibold leading-tight', on ? 'text-white' : 'text-white/90')}>{cat || 'All'}</span>
            </Link>
          )
        })}
      </nav>

      {list.length === 0 ? (
        <EmptyState art={art('hdr-peptides')} title="Nothing matches that search">Try a compound name or a research area.</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="peptide-list">
          {list.map((p) => {
            const offer = offers.get(p.slug)
            return (
              <li key={p.slug} style={accentStyle(accentAt(categories.indexOf(p.category) + 1))}>
                <Link href={`/peptides/${p.slug}`} className="vip-surface vip-focus group flex h-full flex-col overflow-hidden">
                  <span className="relative block">
                    <ArtCover art={artForPeptide(p.slug, p.category)} className="h-32 sm:h-36" sizes="(min-width: 1024px) 500px, (min-width: 640px) 50vw, 100vw" />
                    {offer && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={storeImage(offer.image)}
                        alt=""
                        className="absolute bottom-3 right-3 h-16 w-16 rounded-xl border border-white/15 bg-[#070b14]/70 object-contain p-1 backdrop-blur-md transition-transform duration-500 [transition-timing-function:var(--vip-ease-spring)] group-hover:-translate-y-1 group-hover:rotate-[-4deg] motion-reduce:transition-none"
                        loading="lazy"
                      />
                    )}
                  </span>
                  <span className="-mt-2 flex min-w-0 flex-1 flex-col p-4 pt-0">
                    <span className="vip-accent-ink relative block text-[11px] font-semibold uppercase tracking-wider opacity-90">{p.category}</span>
                    <span className="block font-bold">{p.name}</span>
                    <span className="mt-1 block text-sm leading-snug text-white/65">{p.oneLiner}</span>
                    {offer && <span className="mt-auto block pt-2"><OfferPrice offer={offer} /></span>}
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
