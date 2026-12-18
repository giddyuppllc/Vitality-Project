import Link from 'next/link'
import { ArrowRight, BookOpen, CheckCircle2, ChevronRight, Clock3, FlaskConical, PackageCheck, ShieldCheck, Trash2, FileSearch, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  HYGIENE_ARTICLES,
  HYGIENE_HUB,
  RUO_DISCLAIMER,
  hygieneArticleJsonLd,
  hygieneBreadcrumbJsonLd,
  jsonLdString,
  type HygieneArticle,
} from '@/lib/research-hygiene'
import { cn } from '@/lib/utils'
import type { Art } from '@/lib/vip/art'
import { ArtHeader } from '@/components/vip/art-image'

/**
 * Research hygiene pages, rendered on both hosts from one copy source
 * (lib/research-hygiene.ts). `site` picks each host's own look and its own
 * call to action:
 *   vip    → members get the full supplies list (/supplies, members-only)
 *   global → get the list in the VIP clubhouse (no affiliate links on .global)
 */
export type HygieneSite = 'vip' | 'global'

export interface HygieneCta {
  title: string
  body: string
  primary: { href: string; label: string }
  secondary?: { href: string; label: string }
}

const ICONS: Record<string, LucideIcon> = {
  'aseptic-technique': Sparkles,
  'sterile-single-use-supplies': PackageCheck,
  'storage-and-cleanliness': FlaskConical,
  'sharps-disposal': Trash2,
  'reading-a-certificate-of-analysis': FileSearch,
}

const T = {
  vip: {
    card: 'vip-surface',
    kicker: 'vip-kicker',
    muted: 'text-white/70',
    soft: 'text-white/55',
    link: 'text-brand-300 hover:text-brand-200',
    accent: 'text-brand-300',
    button: 'vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-400',
    ghost: 'vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 px-4 text-sm font-semibold hover:bg-white/[0.06]',
  },
  global: {
    card: 'glass rounded-2xl',
    kicker: 'text-brand-400 text-sm font-medium uppercase tracking-widest',
    muted: 'text-white/60',
    soft: 'text-white/50',
    link: 'text-brand-400 hover:text-brand-300',
    accent: 'text-brand-400',
    button: 'inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-500 px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-400',
    ghost: 'inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 px-5 text-sm font-semibold text-white/85 transition-colors hover:bg-white/5',
  },
} as const

function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(data) }} />
}

export function RuoDisclaimer({ site }: { site: HygieneSite }) {
  const t = T[site]
  return (
    <aside className={cn(t.card, 'flex gap-3 border border-amber-300/20 p-5')} aria-label="Research use only" data-testid="ruo-disclaimer">
      <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-200" aria-hidden="true" />
      <p className={cn('text-sm leading-relaxed', t.muted)}>{RUO_DISCLAIMER}</p>
    </aside>
  )
}

function CtaBlock({ site, cta }: { site: HygieneSite; cta: HygieneCta }) {
  const t = T[site]
  const ext = (href: string) => /^https?:\/\//.test(href)
  const A = ({ href, className, children }: { href: string; className: string; children: React.ReactNode }) =>
    ext(href) ? <a href={href} className={className}>{children}</a> : <Link href={href} className={className}>{children}</Link>
  return (
    <section className={cn(t.card, 'relative overflow-hidden p-6 sm:p-8')} aria-labelledby="hygiene-cta" data-testid="hygiene-cta">
      <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-brand-500/15 blur-3xl" aria-hidden="true" />
      <h2 id="hygiene-cta" className="text-xl font-bold">{cta.title}</h2>
      <p className={cn('mt-2 max-w-xl text-sm leading-relaxed', t.muted)}>{cta.body}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <A href={cta.primary.href} className={t.button}>
          {cta.primary.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </A>
        {cta.secondary && <A href={cta.secondary.href} className={t.ghost}>{cta.secondary.label}</A>}
      </div>
    </section>
  )
}

export function HygieneHubView({ site, base, hubPath, homeName, cta, banner }: { site: HygieneSite; base: string; hubPath: string; homeName: string; cta: HygieneCta; banner?: Art }) {
  const t = T[site]
  const listLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: HYGIENE_HUB.seoTitle,
    description: HYGIENE_HUB.description,
    url: `${base}${hubPath}`,
    hasPart: HYGIENE_ARTICLES.map((a) => ({ '@type': 'Article', headline: a.title, url: `${base}${hubPath}/${a.slug}` })),
  }
  return (
    <div>
      <JsonLd data={[listLd, hygieneBreadcrumbJsonLd({ base, hubPath, homeName })]} />
      {banner ? (
        <ArtHeader art={banner} size="hero" data-testid="hygiene-banner">
          <p className={t.kicker}>{HYGIENE_HUB.kicker}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl [text-shadow:0_2px_18px_rgba(5,8,15,0.6)]">{HYGIENE_HUB.title}</h1>
          <p className="mt-3 max-w-2xl text-lg leading-relaxed text-white/80">{HYGIENE_HUB.intro}</p>
        </ArtHeader>
      ) : (
        <>
          <p className={t.kicker}>{HYGIENE_HUB.kicker}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{HYGIENE_HUB.title}</h1>
          <p className={cn('mt-3 text-lg leading-relaxed', t.muted)}>{HYGIENE_HUB.intro}</p>
        </>
      )}
      <div className="mt-6"><RuoDisclaimer site={site} /></div>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {HYGIENE_ARTICLES.map((a) => {
          const Icon = ICONS[a.slug] ?? BookOpen
          return (
            <li key={a.slug}>
              <Link href={`${hubPath}/${a.slug}`} className={cn(t.card, 'group flex h-full flex-col p-5 transition-colors hover:bg-white/[0.06]', site === 'vip' && 'vip-focus')}>
                <span className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl border border-brand-500/25 bg-brand-500/10">
                    <Icon className={cn('h-5 w-5', t.accent)} aria-hidden="true" />
                  </span>
                  <span className={cn('text-[11px] font-semibold uppercase tracking-[0.16em]', t.soft)}>{a.kicker}</span>
                </span>
                <span className="mt-3 block text-lg font-semibold leading-snug">{a.title}</span>
                <span className={cn('mt-1.5 block text-sm leading-relaxed', t.muted)}>{a.description}</span>
                <span className={cn('mt-auto flex items-center gap-1 pt-4 text-sm font-semibold', t.link)}>
                  Read · {a.readMinutes} min <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
      <div className="mt-10"><CtaBlock site={site} cta={cta} /></div>
    </div>
  )
}

export function HygieneArticleView({
  site,
  article: a,
  base,
  hubPath,
  homeName,
  cta,
  extraLinks = [],
}: {
  site: HygieneSite
  article: HygieneArticle
  base: string
  hubPath: string
  homeName: string
  cta: HygieneCta
  extraLinks?: { href: string; label: string }[]
}) {
  const t = T[site]
  const others = HYGIENE_ARTICLES.filter((x) => x.slug !== a.slug)
  return (
    <article>
      <JsonLd data={hygieneArticleJsonLd(a, { base, hubPath, homeName })} />
      <nav aria-label="Breadcrumb" className={cn('mb-5 text-xs', t.soft)}>
        <ol className="flex flex-wrap items-center gap-1.5">
          <li><Link href="/" className="hover:text-white">{homeName}</Link></li>
          <li aria-hidden="true">/</li>
          <li><Link href={hubPath} className="hover:text-white">{HYGIENE_HUB.title}</Link></li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-white/80">{a.title}</li>
        </ol>
      </nav>
      <p className={t.kicker}>{a.kicker}</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{a.title}</h1>
      <p className={cn('mt-2 flex items-center gap-1.5 text-xs', t.soft)}>
        <Clock3 className="h-3.5 w-3.5" aria-hidden="true" /> {a.readMinutes} min read · Updated
        <time dateTime={a.updated}>{new Date(`${a.updated}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}</time>
      </p>
      <p className={cn('mt-5 text-lg leading-relaxed', t.muted)}>{a.lede}</p>
      <div className="mt-6"><RuoDisclaimer site={site} /></div>

      <div className="mt-8 space-y-8">
        {a.sections.map((s) => (
          <section key={s.heading}>
            <h2 className="text-xl font-bold">{s.heading}</h2>
            {s.paragraphs.map((p) => <p key={p.slice(0, 40)} className={cn('mt-3 leading-relaxed', t.muted)}>{p}</p>)}
            {s.bullets && (
              <ul className="mt-3 space-y-2">
                {s.bullets.map((b) => (
                  <li key={b} className={cn('flex gap-2.5 leading-relaxed', t.muted)}>
                    <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" aria-hidden="true" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <section className={cn(t.card, 'mt-10 p-6')} aria-labelledby="takeaways">
        <h2 id="takeaways" className="text-lg font-bold">Key takeaways</h2>
        <ul className="mt-3 space-y-2">
          {a.takeaways.map((k) => (
            <li key={k} className={cn('flex gap-2.5 text-sm leading-relaxed', t.muted)}>
              <CheckCircle2 className={cn('mt-0.5 h-4 w-4 shrink-0', t.accent)} aria-hidden="true" />
              <span>{k}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-8"><CtaBlock site={site} cta={cta} /></div>

      <nav className={cn(t.card, 'mt-8 p-6')} aria-labelledby="more-guides">
        <h2 id="more-guides" className="text-lg font-bold">More research hygiene guides</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {others.map((o) => (
            <li key={o.slug}>
              <Link href={`${hubPath}/${o.slug}`} className={cn('text-sm font-medium', t.link)}>{o.title} &rarr;</Link>
            </li>
          ))}
          {extraLinks.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className={cn('text-sm font-medium', t.link)}>{l.label} &rarr;</Link>
            </li>
          ))}
        </ul>
      </nav>
    </article>
  )
}
