import Image from 'next/image'
import logo from './vitality-vip-logo.png'

/**
 * The Vitality Project logo (Kevin's mark, lettering in white for the dark
 * clubhouse) with "VIP" in champagne gold. Statically imported so it is served
 * from /_next/static — the clubhouse host 404s everything under public/.
 * Square, tiny slots (favicon, app icon) keep the VP monogram.
 */
/** Intrinsic size of vitality-vip-logo.png (kept here so every bundler agrees). */
const LOGO_W = 1528
const LOGO_H = 420

export function VipLogo({ height = 36, className }: { height?: number; className?: string }) {
  const width = Math.round((LOGO_W / LOGO_H) * height)
  return (
    <Image
      src={logo}
      alt="The Vitality Project VIP"
      width={width}
      height={height}
      className={className}
      priority
    />
  )
}
