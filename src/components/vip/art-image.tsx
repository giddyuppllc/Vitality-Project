import Image from 'next/image'
import type { Art } from '@/lib/vip/art'
import { cn } from '@/lib/utils'

/**
 * Presentational wrappers for the clubhouse artwork (src/lib/vip/art.ts).
 * Server-safe and client-safe: next/image only, no data access.
 *
 * Text never sits on raw photography — every wrapper lays an ink gradient
 * under the area where copy goes.
 */

/** Blur-up only when the import carries its tiny preview (a plain path, as under test, has none). */
const blur = (art: Art) => (typeof art.src === 'object' && art.src.blurDataURL ? 'blur' : 'empty')

/** `sizes` for a banner in the club shell's content column (max-w-7xl less the 15rem sidebar). */
export const BANNER_SIZES = '(min-width: 1024px) 960px, 100vw'

/**
 * A page-top banner: on phones a 160px picture strip with the heading set into
 * its faded lower edge and the rest of the header on solid ink below; from
 * `sm` the picture fills the whole header behind a left-to-right ink wash.
 */
export function ArtHeader({
  art,
  children,
  className,
  size = 'page',
  preload = true,
  sizes = BANNER_SIZES,
  describe = false,
  'data-testid': testId,
}: {
  art: Art
  children: React.ReactNode
  className?: string
  /** `page`: section banner. `hero`: a taller one for detail pages. */
  size?: 'page' | 'hero'
  /** The banner is the page's largest above-the-fold image. */
  preload?: boolean
  sizes?: string
  /** Use the art's alt text (a subject picture, not a section backdrop). */
  describe?: boolean
  'data-testid'?: string
}) {
  const hero = size === 'hero'
  return (
    <header
      className={cn('relative isolate mb-5 overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#0b1220]', className)}
      data-testid={testId}
    >
      <div className={cn('absolute inset-x-0 top-0 -z-10 overflow-hidden sm:inset-y-0 sm:h-auto', hero ? 'h-[200px]' : 'h-[160px]')}>
        {/* Motion (vip.css): the picture drifts slowly (Ken Burns) and, on
            scroll, falls behind the title (parallax). Static when reduced. */}
        <div className="vip-parallax-img absolute inset-0">
          <Image
            src={art.src}
            alt={describe ? art.alt : ''}
            fill
            preload={preload}
            sizes={sizes}
            placeholder={blur(art)}
            className="vip-kenburns-slow object-cover object-[70%_35%]"
          />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b1220] via-[#0b1220]/60 to-[#0b1220]/10 sm:bg-gradient-to-r sm:from-[#070b14]/95 sm:via-[#070b14]/70 sm:to-[#070b14]/5" />
        <div className="absolute inset-x-0 bottom-0 hidden h-3/4 bg-gradient-to-t from-[#070b14]/85 to-transparent sm:block" />
      </div>
      <span className="vip-aurora -z-10" aria-hidden="true" />
      <div
        className={cn(
          'vip-parallax-text relative px-5 pb-5 sm:flex sm:flex-col sm:justify-end sm:px-8 sm:pb-7',
          hero ? 'pt-[148px] sm:min-h-[300px] sm:pt-20' : 'pt-[108px] sm:min-h-[220px] sm:pt-14 lg:min-h-[240px]',
        )}
      >
        {children}
      </div>
    </header>
  )
}

/**
 * Picture at the top of a card. `alt` defaults to "" because cards are links
 * whose own text names the thing; pass `describe` to use the art's alt text.
 */
export function ArtCover({
  art,
  className,
  sizes = '(min-width: 1024px) 340px, (min-width: 640px) 50vw, 100vw',
  describe = false,
  children,
}: {
  art: Art
  className?: string
  sizes?: string
  describe?: boolean
  /** Overlaid on the picture's faded lower edge. */
  children?: React.ReactNode
}) {
  return (
    <div className={cn('relative h-36 w-full overflow-hidden bg-[#0b1220]', className)}>
      <Image
        src={art.src}
        alt={describe ? art.alt : ''}
        fill
        sizes={sizes}
        placeholder={blur(art)}
        className="object-cover object-[center_30%] transition-transform duration-700 ease-out group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-[#0f1729] via-[#0f1729]/25 to-transparent" aria-hidden="true" />
      {children && <div className="absolute inset-x-0 bottom-0 px-5 pb-3">{children}</div>}
    </div>
  )
}

/** A small rounded thumbnail (decorative unless `describe`). */
export function ArtThumb({
  art,
  className,
  sizes = '128px',
  describe = false,
}: {
  art: Art
  className?: string
  sizes?: string
  describe?: boolean
}) {
  return (
    <span className={cn('relative block shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0b1220]', className)}>
      <Image src={art.src} alt={describe ? art.alt : ''} fill sizes={sizes} placeholder={blur(art)} className="object-cover" />
    </span>
  )
}

/**
 * The picture at the top of a detail page's main panel (course, program,
 * challenge, guide) when it has no cover of its own. Described, preloaded:
 * it is the page's first image.
 */
export function ArtTop({ art, className }: { art: Art; className?: string }) {
  return (
    <div className={cn('relative h-44 w-full bg-[#0b1220] sm:h-56', className)}>
      <Image src={art.src} alt={art.alt} fill preload sizes="(min-width: 768px) 768px, 100vw" placeholder={blur(art)} className="object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#0f1729] via-[#0f1729]/20 to-transparent" aria-hidden="true" />
    </div>
  )
}
