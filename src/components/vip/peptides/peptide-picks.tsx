import Link from 'next/link'
import type { MembershipTier } from '@prisma/client'
import { dailyPicks, storeOffers, shopHref } from '@/lib/vip/peptides'
import { artForPeptide } from '@/lib/vip/art'
import { ArtThumb } from '@/components/vip/art-image'
import { SectionHead } from '@/components/vip/academy-ui'
import { OfferPrice } from './offer'
import { ResearchDisclaimer } from './research-disclaimer'

/** Five library entries for this member today, with their member price and a store link. */
export async function PeptidePicks({ userId, accessTier }: { userId: string; accessTier: MembershipTier }) {
  const picks = dailyPicks(userId, 5)
  const offers = await storeOffers(picks.map((p) => p.slug), accessTier)
  return (
    <section aria-labelledby="peptides-h" data-testid="peptide-picks">
      <SectionHead id="peptides-h" title="From the peptide library" href="/peptides" linkLabel="All peptides" />
      <ul className="space-y-3">
        {picks.map((p) => {
          const offer = offers.get(p.slug)
          return (
            <li key={p.slug} className="vip-surface flex gap-4 p-4">
              <Link href={`/peptides/${p.slug}`} tabIndex={-1} aria-hidden="true" className="shrink-0">
                <ArtThumb art={artForPeptide(p.slug, p.category)} className="h-[84px] w-[84px] sm:h-[96px] sm:w-[128px]" sizes="(min-width: 640px) 128px, 84px" />
              </Link>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-300/80">{p.category}</p>
                <p className="font-bold">{p.name}</p>
                <p className="mt-0.5 text-sm leading-snug text-white/65">{p.oneLiner}</p>
                <p className="mt-1 text-xs text-white/50">Studied for: {p.researchAreas.slice(0, 3).map((r) => r.area).join(' · ')}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                  {offer && <OfferPrice offer={offer} />}
                  <Link href={`/peptides/${p.slug}`} className="vip-focus inline-flex min-h-[40px] items-center text-sm font-semibold text-brand-300 hover:text-white">
                    Research summary
                  </Link>
                  {offer && (
                    <a href={shopHref(p.slug)} className="vip-focus inline-flex min-h-[40px] items-center text-sm font-semibold text-white/80 hover:text-white">
                      View at The Vitality Project →
                    </a>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      <ResearchDisclaimer compact className="mt-3" />
    </section>
  )
}
