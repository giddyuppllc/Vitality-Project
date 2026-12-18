import type { MembershipTier } from '@prisma/client'
import { cn } from '@/lib/utils'
import { TIER_BENEFITS } from '@/lib/membership-tiers'
import Image from 'next/image'
import type { Art } from '@/lib/vip/art'
import { VipLogo } from './brand/vip-logo'
import { ArtHeader } from './art-image'

/**
 * Small presentational pieces shared by the clubhouse pages (server-safe).
 */

/** Clubhouse wordmark: The Vitality Project logo with VIP. */
export function Wordmark({ compact = false }: { compact?: boolean }) {
  return <VipLogo height={compact ? 34 : 46} />
}

const TIER_STYLE: Record<MembershipTier, string> = {
  NONE: 'border-white/10 text-white/50',
  CLUB: 'border-white/20 bg-white/[0.06] text-white/80',
  PLUS: 'border-brand-400/40 bg-brand-500/15 text-brand-200',
  PREMIUM: 'border-[#d4b26a]/50 bg-[#d4b26a]/10 text-[#ead7a8]',
}

export function TierBadge({ tier, admin, className }: { tier: MembershipTier; admin?: boolean; className?: string }) {
  if (admin) {
    return (
      <span className={cn('inline-flex items-center rounded-full border border-emerald-300/40 bg-emerald-300/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-100', className)}>
        Team
      </span>
    )
  }
  if (tier === 'NONE') return null
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold', TIER_STYLE[tier], className)}>
      {TIER_BENEFITS[tier].label}
    </span>
  )
}

export function Avatar({
  name,
  src,
  size = 40,
  className,
}: {
  name: string
  src?: string | null
  size?: number
  className?: string
}) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || '•'
  return (
    <span
      className={cn('relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full border border-white/15 bg-gradient-to-br from-brand-800/70 to-dark-700 font-semibold text-white/90', className)}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size / 2.8)) }}
      aria-hidden="true"
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- members-only media route, not optimisable by next/image
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </span>
  )
}

export function EmptyState({ title, children, art }: { title: string; children?: React.ReactNode; art?: Art }) {
  return (
    <div className={cn('vip-surface px-6 py-10 text-center', art && 'relative isolate overflow-hidden py-14')}>
      {art && (
        <div className="absolute inset-0 -z-10" aria-hidden="true">
          <Image src={art.src} alt="" fill sizes="(min-width: 1024px) 960px, 100vw" placeholder="blur" className="object-cover opacity-30" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(15,23,41,0.92),rgba(15,23,41,0.55))]" />
        </div>
      )}
      <p className="font-semibold text-white/90">{title}</p>
      {children && <div className={cn('mt-2 text-sm', art ? 'text-white/70' : 'text-white/55')}>{children}</div>}
    </div>
  )
}

/**
 * Page title + intro. With `art`, the header becomes a picture banner
 * (ArtHeader): short on phones, taller from `sm`, text always on an ink wash.
 */
export function PageHeader({ title, intro, children, art }: { title: string; intro?: string; children?: React.ReactNode; art?: Art }) {
  const inner = (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className={cn('text-2xl font-bold tracking-tight sm:text-[28px]', art && 'sm:text-[32px] [text-shadow:0_2px_18px_rgba(5,8,15,0.6)]')}>{title}</h1>
        {children}
      </div>
      {intro && <p className={cn('mt-1.5 max-w-2xl text-[15px] leading-relaxed', art ? 'text-white/75' : 'text-white/60')}>{intro}</p>}
    </>
  )
  if (art) return <ArtHeader art={art} data-testid="page-banner">{inner}</ArtHeader>
  return (
    <div className="relative mb-5">
      <span className="vip-aurora vip-aurora-soft -z-10" aria-hidden="true" />
      {inner}
    </div>
  )
}

export function timeAgo(iso: string | Date, now = Date.now()): string {
  const t = typeof iso === 'string' ? new Date(iso).getTime() : iso.getTime()
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h`
  const d = Math.round(h / 24)
  if (d < 7) return `${d}d`
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
