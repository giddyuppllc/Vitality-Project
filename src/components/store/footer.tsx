import Link from 'next/link'
import Image from 'next/image'
import { NewsletterSignup } from './newsletter-signup'
import { contentBlock, str, type ContentValues } from '@/lib/site-content-defs'

/** `copy` = the Page copy → Footer block (the shipped copy when not passed). */
export function Footer({ categories = [], copy }: { categories?: { slug: string; name: string }[]; copy?: ContentValues }) {
  const c = copy ?? contentBlock('site.footer')!.defaults
  return (
    <footer className="border-t border-white/10 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Newsletter band */}
        <div className="glass relative overflow-hidden rounded-2xl p-6 md:p-8 mb-12 flex flex-col md:flex-row md:items-center gap-6">
          <div aria-hidden="true" className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-brand-300/60 to-transparent" />
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-white mb-1">{str(c, 'newsletterHeading')}</h3>
            <p className="text-white/50 text-sm max-w-md">{str(c, 'newsletterBody')}</p>
          </div>
          <div className="md:w-96">
            <NewsletterSignup source="footer" />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-8">
          <div className="col-span-2 md:col-span-1">
            <Image
              src="/logo-edited.png"
              alt="The Vitality Project"
              width={473}
              height={399}
              sizes="120px"
              className="h-20 w-auto object-contain -ml-2 mb-2"
              style={{ filter: 'invert(1) hue-rotate(180deg) brightness(1.15)' }}
            />
            <p className="text-white/60 text-sm max-w-xs">{str(c, 'tagline')}</p>
          </div>
          <div>
            <h4 className="font-semibold text-white/80 mb-3 text-sm">Shop</h4>
            <ul className="store-footer-links space-y-2 text-sm text-white/60">
              <li><Link href="/products" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">All Products</Link></li>
              <li><Link href="/stacks" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Stacks</Link></li>
              {categories.map((c) => (
                <li key={c.slug}><Link href={`/products?category=${encodeURIComponent(c.slug)}`} className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">{c.name}</Link></li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white/80 mb-3 text-sm">Learn</h4>
            <ul className="store-footer-links space-y-2 text-sm text-white/60">
              <li><Link href="/what-are-peptides" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">What Are Peptides</Link></li>
              <li><Link href="/how-peptides-work" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">How They Work</Link></li>
              <li><Link href="/peptides-safety" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Safety & Quality</Link></li>
              <li><Link href="/learn/research-hygiene" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Research Hygiene</Link></li>
              <li><Link href="/blog" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Blog</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white/80 mb-3 text-sm">Company</h4>
            <ul className="store-footer-links space-y-2 text-sm text-white/60">
              <li><Link href="/about" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">About</Link></li>
              <li><Link href="/research" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Research</Link></li>
              <li><Link href="/coa" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Certificates of Analysis</Link></li>
              <li><Link href="/faq" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">FAQ</Link></li>
              <li><Link href="/contact" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Contact</Link></li>
              <li><Link href="/track" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Track Your Order</Link></li>
              <li><Link href="/shipping" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Shipping Policy</Link></li>
              <li><Link href="/affiliate" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Affiliates</Link></li>
              <li><Link href="/wholesale" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Wholesale</Link></li>
              <li><Link href="/privacy" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Privacy Policy</Link></li>
              <li><Link href="/terms" className="inline-block hover:text-white hover:translate-x-0.5 transition-all duration-200">Terms of Service</Link></li>
            </ul>
          </div>
        </div>

        {/* RUO Legal Block */}
        <div className="mt-8 pt-8 border-t border-white/10">
          <div className="glass rounded-xl p-5 mb-6">
            <p className="text-white/60 text-xs leading-relaxed">
              <strong className="text-white/75">Research Use Only Disclaimer:</strong> All products sold by The Vitality Project are intended strictly for in vitro laboratory research and scientific study. They are not intended for human or animal consumption, diagnostic use, or therapeutic application. These products have not been evaluated by the Food and Drug Administration (FDA) and are not approved to diagnose, treat, cure, or prevent any disease or medical condition. By purchasing from this site you confirm you are a qualified researcher and agree to our{' '}
              <Link href="/terms" className="text-brand-300 underline-offset-2 hover:underline hover:text-brand-200">Terms of Service</Link>.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
            <p className="text-white/60 text-xs">© {new Date().getFullYear()} The Vitality Project. All rights reserved.</p>
            {str(c, 'bottomRight') && <p className="text-white/60 text-xs">{str(c, 'bottomRight')}</p>}
          </div>
        </div>
      </div>
    </footer>
  )
}
