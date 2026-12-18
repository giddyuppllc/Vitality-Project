import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { peptideBySlug, storeImage, storeOffers, type Evidence } from '@/lib/vip/peptides'
import { ResearchDisclaimer } from '@/components/vip/peptides/research-disclaimer'
import { OfferPrice, ShopLink } from '@/components/vip/peptides/offer'
import { ArtHeader } from '@/components/vip/art-image'
import { artForPeptide } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const p = peptideBySlug((await params).slug)
  return { title: p ? p.name : 'Peptide library' }
}

const EVIDENCE_STYLE: Record<Evidence, string> = {
  'in vitro': 'border-white/15 text-white/70',
  animal: 'border-amber-300/30 text-amber-200',
  'early human': 'border-sky-300/30 text-sky-200',
  'clinical trials': 'border-emerald-300/30 text-emerald-200',
}

export default async function PeptidePage({ params }: { params: Promise<{ slug: string }> }) {
  const viewer = await requireVipPage('member')
  const p = peptideBySlug((await params).slug)
  if (!p) notFound()
  const offer = (await storeOffers([p.slug], viewer.accessTier)).get(p.slug)
  const pic = artForPeptide(p.slug, p.category)

  return (
    <article className="mx-auto max-w-3xl">
      <Link href="/peptides" className="vip-focus mb-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-white/60 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Peptide library
      </Link>

      <ArtHeader art={pic} size="hero" describe sizes="(min-width: 768px) 768px, 100vw" data-testid="peptide-hero">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-200">{p.category}</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl [text-shadow:0_2px_18px_rgba(5,8,15,0.6)]">{p.name}</h1>
        {p.alsoKnownAs.length > 0 && <p className="mt-1 text-sm text-white/65">Also known as {p.alsoKnownAs.join(', ')}</p>}
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-white/85">{p.oneLiner}</p>
      </ArtHeader>

      {offer && (
        <section className="vip-surface-strong mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center" aria-label="At The Vitality Project">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={storeImage(offer.image)} alt={`${p.name} research vial`} className="h-28 w-28 shrink-0 rounded-xl bg-black/30 object-contain" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-white/60">At The Vitality Project{offer.sizes.length ? ` · ${offer.sizes.join(', ')}` : ''}</p>
            <div className="mt-1"><OfferPrice offer={offer} size="lg" /></div>
            <p className="mt-1 text-xs text-white/50">Your Clubhouse login works there too — same account.</p>
          </div>
          <ShopLink slug={p.slug} />
        </section>
      )}

      <ResearchDisclaimer className="mb-6" />

      <section className="mb-6 space-y-3 text-[15px] leading-relaxed text-white/80">
        {p.overview.split('\n\n').map((para, i) => <p key={i}>{para}</p>)}
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-lg font-bold">Worth knowing</h2>
        <ul className="space-y-2">
          {p.uniqueFacts.map((f, i) => (
            <li key={i} className="vip-surface px-4 py-3 text-sm leading-relaxed text-white/80">{f}</li>
          ))}
        </ul>
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-lg font-bold">What research has studied</h2>
        <ul className="space-y-3">
          {p.researchAreas.map((r, i) => (
            <li key={i} className="vip-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{r.area}</h3>
                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${EVIDENCE_STYLE[r.evidence]}`}>
                  {r.evidence}
                </span>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-white/70">{r.summary}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-lg font-bold">Research status</h2>
        <p className="text-sm leading-relaxed text-white/75">{p.researchStatus}</p>
      </section>

      <section className="mb-8">
        <h2 className="mb-2 text-lg font-bold">Published studies</h2>
        <ol className="space-y-2 text-sm">
          {p.citations.map((c) => (
            <li key={c.pmid}>
              <a
                href={`https://pubmed.ncbi.nlm.nih.gov/${c.pmid}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="vip-focus group inline-flex gap-1.5 text-white/80 hover:text-white"
              >
                <span>
                  {c.title} <span className="text-white/50">{c.journal}, {c.year}.</span>
                </span>
                <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/40 group-hover:text-white/70" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-white/45">Source: PubMed, U.S. National Library of Medicine.</p>
      </section>
    </article>
  )
}
