import { Archive, ArrowUpRight, Clock3, FlaskConical, Package, ShieldAlert, SprayCan, Syringe, Thermometer } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { AFFILIATE_DISCLOSURE, AFFILIATE_REL, SUPPLIES_COPY, isUploadedImage, supplyCategoryLabel, type SupplyItem } from '@/lib/vip/supplies'
import { cn } from '@/lib/utils'

/**
 * Category artwork: a clean icon plate per category. Amazon's product photos
 * are never hotlinked; an admin upload (/api/admin/vip/images) replaces the
 * plate when there is one.
 */
const CATEGORY_ART: Record<string, { icon: LucideIcon; accent: LucideIcon; tone: string; glow: string }> = {
  DISPENSING: { icon: Syringe, accent: FlaskConical, tone: 'text-brand-200', glow: 'from-brand-500/30 via-brand-500/5' },
  SURFACE_PREP: { icon: SprayCan, accent: Package, tone: 'text-emerald-200', glow: 'from-emerald-500/25 via-emerald-500/5' },
  SHARPS: { icon: ShieldAlert, accent: Archive, tone: 'text-amber-200', glow: 'from-amber-500/25 via-amber-500/5' },
  DILUENTS: { icon: FlaskConical, accent: Syringe, tone: 'text-sky-200', glow: 'from-sky-500/25 via-sky-500/5' },
  STORAGE: { icon: Thermometer, accent: Archive, tone: 'text-[#ead7a8]', glow: 'from-[#d4b26a]/25 via-[#d4b26a]/5' },
}
const FALLBACK_ART = { icon: Package, accent: Archive, tone: 'text-white/80', glow: 'from-white/15 via-white/5' }

export function CategoryPlate({ category, className }: { category: string; className?: string }) {
  const a = CATEGORY_ART[category] ?? FALLBACK_ART
  return (
    <div className={cn('relative isolate overflow-hidden bg-[#0b1322]', className)} aria-hidden="true" data-testid="category-plate">
      <div className={cn('absolute inset-0 -z-10 bg-gradient-to-br to-transparent', a.glow)} />
      <div className="absolute -right-6 -top-6 h-28 w-28 rounded-full border border-white/[0.06]" />
      <div className="absolute -bottom-10 -left-8 h-36 w-36 rounded-full border border-white/[0.05]" />
      <a.accent className="absolute bottom-3 right-4 h-8 w-8 rotate-12 text-white/[0.08]" strokeWidth={1.25} />
      <div className="grid h-full place-items-center">
        <span className="grid h-16 w-16 place-items-center rounded-2xl border border-white/10 bg-white/[0.04] shadow-[0_10px_40px_-12px_rgba(0,0,0,0.6)] backdrop-blur">
          <a.icon className={cn('h-8 w-8', a.tone)} strokeWidth={1.5} />
        </span>
      </div>
    </div>
  )
}

export function SupplyCard({ item }: { item: SupplyItem }) {
  const link = item.affiliateUrl && /^https:\/\//i.test(item.affiliateUrl) ? item.affiliateUrl : null
  return (
    <article className="vip-surface flex h-full flex-col overflow-hidden" data-testid="supply-card">
      {isUploadedImage(item.imageUrl) ? (
        // eslint-disable-next-line @next/next/no-img-element -- members-only upload served by /api/vip/media
        <img src={item.imageUrl} alt="" className="aspect-[5/2] w-full bg-white object-contain p-3 sm:aspect-[16/9]" loading="lazy" />
      ) : (
        <CategoryPlate category={item.category} className="aspect-[5/2] w-full sm:aspect-[16/9]" />
      )}
      <div className="flex flex-1 flex-col p-5">
        <p className="vip-kicker">{supplyCategoryLabel(item.category)}</p>
        <h3 className="mt-1.5 text-[15px] font-semibold leading-snug">{item.name}</h3>
        {item.description && <p className="mt-2 text-sm leading-relaxed text-white/65">{item.description}</p>}
        <div className="mt-auto pt-4">
          {link ? (
            <a
              href={link}
              target="_blank"
              rel={AFFILIATE_REL}
              className="vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-400"
            >
              {SUPPLIES_COPY.buy}
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : (
            <span
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 px-4 text-sm font-medium text-white/55"
              data-testid="link-coming-soon"
            >
              <Clock3 className="h-4 w-4" aria-hidden="true" />
              {SUPPLIES_COPY.comingSoon}
            </span>
          )}
          {link && <p className="mt-2 text-[11px] leading-snug text-white/45">{AFFILIATE_DISCLOSURE}</p>}
        </div>
      </div>
    </article>
  )
}
