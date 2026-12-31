import Link from 'next/link'
import Image from 'next/image'
import { buttonClasses } from '@/components/ui/button'
import { ArrowRight, Shield, Zap, Lock, Package, FlaskConical, Dna, Brain, Sparkles, Star } from 'lucide-react'
import { getFeaturedProducts } from '@/lib/catalog'
import { ProductCard } from '@/components/store/product-card'
import { CountUp } from '@/components/motion/count-up'
import { getContents } from '@/lib/site-content'
import { cards, str } from '@/lib/site-content-defs'

// The copy, photos and buttons on this page are edited at /admin/content →
// Homepage (lib/site-content-defs.ts holds the shipped copy). Icons follow
// each card's position.
const HOME_BLOCKS = ['home.hero', 'home.trust', 'home.story', 'home.categories', 'home.featured', 'home.quality', 'home.cta'] as const
const TRUST_ICONS = [Shield, Lock, Zap, Package]
const CATEGORY_ICONS = [Zap, Dna, Sparkles, Brain]

export default async function HomePage() {
  const [featured, c] = await Promise.all([getFeaturedProducts(), getContents(HOME_BLOCKS)])
  const hero = c['home.hero']
  const story = c['home.story']
  const quality = c['home.quality']
  const cta = c['home.cta']
  const features = cards(c['home.trust'], 'cards').map((x, i) => ({ ...x, href: x.href || '/', icon: TRUST_ICONS[i % TRUST_ICONS.length] }))
  const categories = cards(c['home.categories'], 'cards').map((x, i) => ({ ...x, href: x.href || '/products', image: x.image || '', icon: CATEGORY_ICONS[i % CATEGORY_ICONS.length] }))
  const stat = Number.parseInt(str(quality, 'statValue'), 10)

  return (
    <>
      {/* ── HERO ─────────────────────────────────────────────────────── */}
      <section className="relative min-h-[92vh] flex items-center overflow-hidden">
        {/* Full-bleed hero image */}
        <div className="absolute inset-0 z-0 overflow-hidden">
          <div className="store-kenburns absolute inset-0">
            <Image
              src={str(hero, 'image')}
              alt="Active lifestyle"
              fill
              sizes="100vw"
              className="object-cover object-center"
              priority
            />
          </div>
          {/* Gradient overlay — lets the image breathe while keeping text readable */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/40 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0c0e1a] via-transparent to-transparent" />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-32 w-full">
          <div className="glass relative overflow-hidden p-7 sm:p-14 max-w-2xl shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)]">
            {/* A lit top edge on the hero glass. */}
            <div aria-hidden="true" className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-brand-300/70 to-transparent" />
            <h1 className="store-rise text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.1] mb-6 tracking-tight">
              {str(hero, 'title')}
              {str(hero, 'titleHighlight') && <>{' '}<span className="store-shine-text">{str(hero, 'titleHighlight')}</span></>}
            </h1>
            <p className="store-rise [--i:1] text-base sm:text-lg text-white/75 mb-4 leading-relaxed max-w-lg">
              {str(hero, 'body')}
            </p>
            {str(hero, 'subline') && (
              <p className="store-rise [--i:2] text-sm text-brand-200 mb-8">{str(hero, 'subline')}</p>
            )}
            <div className="store-rise [--i:3] flex flex-wrap gap-3">
              <Link href={str(hero, 'primaryHref')} className={buttonClasses({ size: 'lg' })}>
                  <Sparkles className="w-5 h-5" />
                  {str(hero, 'primaryLabel')}
                </Link>
              {str(hero, 'secondaryLabel') && str(hero, 'secondaryHref') && (
                <Link href={str(hero, 'secondaryHref')} className={buttonClasses({ variant: 'secondary', size: 'lg' })}>
                  {str(hero, 'secondaryLabel')}
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── TRUST BAR ────────────────────────────────────────────────── */}
      {features.length > 0 && <section className="py-12 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="store-grid grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {features.map((f) => (
              <Link key={f.title} href={f.href} className="group glass rounded-2xl p-4 sm:p-5 card-hover h-full block">
                <div>
                  <div className="store-icon w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center mb-3">
                    <f.icon className="w-5 h-5 text-brand-400" />
                  </div>
                  <h3 className="font-semibold text-white text-sm mb-1">{f.title}</h3>
                  <p className="text-xs text-white/40 leading-relaxed">{f.desc}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>}

      {/* ── LIFESTYLE SPLIT — image + glass text ─────────────────────── */}
      <section className="py-14 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
            <div className="store-reveal group relative aspect-[4/3] rounded-3xl overflow-hidden shadow-[0_30px_70px_-35px_rgba(0,0,0,0.9)]">
              <Image
                src={str(story, 'image')}
                alt="Morning routine"
                fill
                sizes="(max-width: 1024px) 100vw, 640px"
                className="object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-[1.04]"
              />
              <div aria-hidden="true" className="absolute inset-0 rounded-3xl ring-1 ring-inset ring-white/10" />
            </div>
            <div className="store-reveal glass p-7 sm:p-10 rounded-3xl">
              <FlaskConical className="w-8 h-8 text-brand-400 mb-4" />
              <h2 className="text-3xl font-bold mb-4">{str(story, 'heading')}</h2>
              <p className="text-white/60 leading-relaxed mb-6 whitespace-pre-line">{str(story, 'body')}</p>
              {str(story, 'buttonLabel') && str(story, 'buttonHref') && (
                <Link href={str(story, 'buttonHref')} className={buttonClasses({ variant: 'secondary' })}>
                  {str(story, 'buttonLabel')} <ArrowRight className="w-4 h-4" />
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── SHOP BY CATEGORY ─────────────────────────────────────────── */}
      {categories.length > 0 && <section className="py-14 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="store-reveal text-center mb-8 sm:mb-12">
            <h2 className="text-3xl font-bold mb-3">{str(c['home.categories'], 'heading')}</h2>
            {str(c['home.categories'], 'subheading') && <p className="text-white/40">{str(c['home.categories'], 'subheading')}</p>}
          </div>
          <div className="store-grid grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
            {categories.map((cat) => (
              <Link key={cat.title} href={cat.href} className="group glass rounded-2xl overflow-hidden card-hover cursor-pointer h-full block">
                <div>
                  <div className="relative aspect-[3/2] overflow-hidden">
                    <div className="store-pan absolute -inset-2">
                      <Image
                        src={cat.image}
                        alt={cat.title}
                        fill
                        sizes="(max-width: 1024px) 50vw, 320px"
                        className="object-cover group-hover:scale-105 transition-transform duration-700"
                      />
                    </div>
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                    <div className="absolute bottom-3 left-3">
                      <div className="store-icon w-8 h-8 rounded-lg bg-brand-500/20 backdrop-blur-sm border border-brand-500/30 flex items-center justify-center">
                        <cat.icon className="w-4 h-4 text-brand-300" />
                      </div>
                    </div>
                  </div>
                  <div className="p-3 sm:p-4">
                    <h3 className="font-semibold text-white text-sm mb-1 transition-colors group-hover:text-brand-100">{cat.title}</h3>
                    <p className="text-xs text-white/40 leading-relaxed">{cat.desc}</p>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>}

      {/* ── FEATURED PRODUCTS ────────────────────────────────────────── */}
      {featured.length > 0 && (
        <section className="py-14 sm:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="store-reveal flex items-end justify-between gap-4 mb-8 sm:mb-10">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold mb-2">{str(c['home.featured'], 'heading')}</h2>
                {str(c['home.featured'], 'subheading') && <p className="text-white/40">{str(c['home.featured'], 'subheading')}</p>}
              </div>
              <Link href="/products" className="group/all shrink-0 min-h-11 inline-flex items-center gap-1 text-brand-300 hover:text-brand-200 text-sm whitespace-nowrap">
                View all <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover/all:translate-x-1" />
              </Link>
            </div>
            <div className="store-grid grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
              {featured.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── LAB IMAGE BREAK ──────────────────────────────────────────── */}
      <section className="py-14 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Tall on phones so the copy never clips; cinematic from md up. */}
          <div className="store-reveal group relative rounded-3xl overflow-hidden aspect-[4/5] sm:aspect-[16/9] lg:aspect-[21/9] shadow-[0_40px_90px_-45px_rgba(0,0,0,0.95)]">
            <Image
              src={str(quality, 'image')}
              alt="Pharmaceutical grade vials"
              fill
              sizes="(max-width: 1280px) 100vw, 1280px"
              className="object-cover object-[65%_center] transition-transform duration-[1600ms] ease-out group-hover:scale-[1.03]"
            />
            <div className="absolute inset-0 bg-gradient-to-t sm:bg-gradient-to-r from-black/80 via-black/40 to-transparent" />
            <div className="absolute inset-0 flex items-end sm:items-center">
              <div className="p-6 sm:px-12 max-w-lg">
                {str(quality, 'kicker') && <p className="text-xs text-brand-300 uppercase tracking-widest mb-2">{str(quality, 'kicker')}</p>}
                <h2 className="text-3xl sm:text-4xl font-bold mb-3">
                  {Number.isFinite(stat) && <><CountUp value={stat} suffix={str(quality, 'statSuffix')} />{' '}</>}
                  {str(quality, 'heading')}
                </h2>
                <p className="text-white/75 text-sm leading-relaxed mb-4 whitespace-pre-line">{str(quality, 'body')}</p>
                {str(quality, 'buttonLabel') && str(quality, 'buttonHref') && (
                  <Link href={str(quality, 'buttonHref')} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                    {str(quality, 'buttonLabel')} <ArrowRight className="w-4 h-4" />
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── MEMBERSHIP CTA ─────────────────────────────────────────── */}
      <section className="py-14 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="store-reveal glass relative overflow-hidden isolate p-8 sm:p-16 rounded-3xl text-center">
            <div aria-hidden="true" className="store-aurora" />
            <div aria-hidden="true" className="absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-brand-300/70 to-transparent" />
            <Sparkles className="w-10 h-10 text-brand-300 mx-auto mb-4 drop-shadow-[0_0_14px_rgba(129,147,248,0.8)]" />
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">{str(cta, 'heading')}</h2>
            <p className="text-white/50 mb-3 max-w-md mx-auto leading-relaxed whitespace-pre-line">{str(cta, 'body')}</p>
            {str(cta, 'note') ? <p className="text-sm text-brand-200/90 mb-8">{str(cta, 'note')}</p> : <div className="mb-5" />}
            <div className="flex flex-wrap justify-center gap-4">
              <Link href={str(cta, 'primaryHref')} className={buttonClasses({ size: 'lg' })}>
                  <Sparkles className="w-5 h-5" />
                  {str(cta, 'primaryLabel')}
                </Link>
              {str(cta, 'secondaryLabel') && str(cta, 'secondaryHref') && (
                <Link href={str(cta, 'secondaryHref')} className={buttonClasses({ variant: 'outline', size: 'lg' })}>{str(cta, 'secondaryLabel')}</Link>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
