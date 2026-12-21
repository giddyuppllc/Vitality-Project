import Link from 'next/link'
import Image from 'next/image'
import { buttonClasses } from '@/components/ui/button'
import { ArrowRight, Shield, Zap, Lock, Package, FlaskConical, Dna, Brain, Sparkles, Star } from 'lucide-react'
import { getFeaturedProducts } from '@/lib/catalog'
import { ProductCard } from '@/components/store/product-card'
import { CountUp } from '@/components/motion/count-up'

const features = [
  { icon: Shield, title: 'Private Infrastructure', desc: 'Dedicated servers. No third-party cloud dependencies.', href: '/about' },
  { icon: Lock, title: 'Data Sovereignty', desc: 'Full ownership of your data, transactions, and records.', href: '/privacy' },
  { icon: Zap, title: 'Lab Tested', desc: 'Third-party verified. 98%+ purity. CoA on request.', href: '/peptides-safety' },
  { icon: Package, title: 'Discreet Shipping', desc: 'Plain packaging. No branding on exterior.', href: '/shipping' },
]

const categories = [
  { icon: Zap, title: 'Repair & Recovery', desc: 'Tissue repair, gut health, connective tissue research', href: '/products?category=repair-recovery', image: '/images/lifestyle/outdoor-performance.png' },
  { icon: Dna, title: 'Body Composition', desc: 'GH secretagogues, metabolic optimization research', href: '/products?category=body-composition', image: '/images/lifestyle/active-lifestyle.png' },
  { icon: Sparkles, title: 'Longevity & Aesthetics', desc: 'Skin biology, collagen, cellular longevity research', href: '/products?category=longevity-aesthetics', image: '/images/lifestyle/recovery-routine.png' },
  { icon: Brain, title: 'Neuro & Mood', desc: 'Anxiolytic, nootropic, cognitive research', href: '/products?category=neuro-mood', image: '/images/lifestyle/focus-discipline.png' },
]

export default async function HomePage() {
  const featured = await getFeaturedProducts()

  return (
    <>
      {/* ── HERO ─────────────────────────────────────────────────────── */}
      <section className="relative min-h-[92vh] flex items-center overflow-hidden">
        {/* Full-bleed hero image */}
        <div className="absolute inset-0 z-0 overflow-hidden">
          <div className="store-kenburns absolute inset-0">
            <Image
              src="/images/lifestyle/hero-athlete-sunrise.png"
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
              Elevate Your{' '}
              <span className="store-shine-text">Vitality</span>
            </h1>
            <p className="store-rise [--i:1] text-base sm:text-lg text-white/75 mb-4 leading-relaxed max-w-lg">
              Research-grade peptides. Lab-verified purity. Private infrastructure. Built for people who take their biology seriously.
            </p>
            <p className="store-rise [--i:2] text-sm text-brand-200 mb-8">
              Members get first access + exclusive pricing.
            </p>
            <div className="store-rise [--i:3] flex flex-wrap gap-3">
              <Link href="/membership" className={buttonClasses({ size: 'lg' })}>
                  <Sparkles className="w-5 h-5" />
                  Join The Membership
                </Link>
              <Link href="/products" className={buttonClasses({ variant: 'secondary', size: 'lg' })}>
                  Browse Catalog
                </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── TRUST BAR ────────────────────────────────────────────────── */}
      <section className="py-12 sm:py-16">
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
      </section>

      {/* ── LIFESTYLE SPLIT — image + glass text ─────────────────────── */}
      <section className="py-14 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
            <div className="store-reveal group relative aspect-[4/3] rounded-3xl overflow-hidden shadow-[0_30px_70px_-35px_rgba(0,0,0,0.9)]">
              <Image
                src="/images/lifestyle/wellness-morning.png"
                alt="Morning routine"
                fill
                sizes="(max-width: 1024px) 100vw, 640px"
                className="object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-[1.04]"
              />
              <div aria-hidden="true" className="absolute inset-0 rounded-3xl ring-1 ring-inset ring-white/10" />
            </div>
            <div className="store-reveal glass p-7 sm:p-10 rounded-3xl">
              <FlaskConical className="w-8 h-8 text-brand-400 mb-4" />
              <h2 className="text-3xl font-bold mb-4">Built for Serious Researchers</h2>
              <p className="text-white/60 leading-relaxed mb-6">
                Every compound in our catalog is sourced from verified synthesis labs, tested independently for purity, and shipped on private infrastructure with zero third-party data exposure. No middlemen. No gray market. No compromises.
              </p>
              <Link href="/about" className={buttonClasses({ variant: 'secondary' })}>
                  Our Standards <ArrowRight className="w-4 h-4" />
                </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── SHOP BY CATEGORY ─────────────────────────────────────────── */}
      <section className="py-14 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="store-reveal text-center mb-8 sm:mb-12">
            <h2 className="text-3xl font-bold mb-3">Shop by Research Area</h2>
            <p className="text-white/40">Curated categories for focused study</p>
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
      </section>

      {/* ── FEATURED PRODUCTS ────────────────────────────────────────── */}
      {featured.length > 0 && (
        <section className="py-14 sm:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="store-reveal flex items-end justify-between gap-4 mb-8 sm:mb-10">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold mb-2">Featured Compounds</h2>
                <p className="text-white/40">Our most popular research peptides</p>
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
              src="/images/lifestyle/lab-quality.png"
              alt="Pharmaceutical grade vials"
              fill
              sizes="(max-width: 1280px) 100vw, 1280px"
              className="object-cover object-[65%_center] transition-transform duration-[1600ms] ease-out group-hover:scale-[1.03]"
            />
            <div className="absolute inset-0 bg-gradient-to-t sm:bg-gradient-to-r from-black/80 via-black/40 to-transparent" />
            <div className="absolute inset-0 flex items-end sm:items-center">
              <div className="p-6 sm:px-12 max-w-lg">
                <p className="text-xs text-brand-300 uppercase tracking-widest mb-2">Quality Guarantee</p>
                <h2 className="text-3xl sm:text-4xl font-bold mb-3"><CountUp value={98} suffix="%+" /> Purity Standard</h2>
                <p className="text-white/75 text-sm leading-relaxed mb-4">
                  Every vial is third-party tested. Certificate of Analysis available on request. No exceptions.
                </p>
                <Link href="/peptides-safety" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                    Our Standards <ArrowRight className="w-4 h-4" />
                  </Link>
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
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">Vitalize Your Project</h2>
            <p className="text-white/50 mb-3 max-w-md mx-auto leading-relaxed">
              Pay less. Get more. Every month. Members get early access, exclusive pricing, and compounds you won't find anywhere else.
            </p>
            <p className="text-sm text-brand-200/90 mb-8">Pay by Zelle — your membership activates as soon as funds clear.</p>
            <div className="flex flex-wrap justify-center gap-4">
              <Link href="/membership" className={buttonClasses({ size: 'lg' })}>
                  <Sparkles className="w-5 h-5" />
                  Join The Membership
                </Link>
              <Link href="/affiliate" className={buttonClasses({ variant: 'outline', size: 'lg' })}>Become an Affiliate</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
