import { Sparkles } from 'lucide-react'
import { liveBanner } from '@/lib/promotions'

/**
 * Store-wide promotion banner (admin: Membership & promos → Promotions →
 * "Store banner"). Shows the highest-priority live promotion open to everyone
 * that has banner text; nothing otherwise. Same for every visitor.
 */
export async function PromoBanner() {
  const banner = await liveBanner().catch(() => null)
  if (!banner) return null
  return (
    <div className="bg-gradient-to-r from-amber-500/20 via-amber-400/15 to-amber-500/20 border-b border-amber-400/30" data-testid="promo-banner">
      <p className="max-w-7xl mx-auto px-4 py-1.5 text-center text-xs sm:text-sm text-amber-100 flex items-center justify-center gap-2">
        <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        <span>{banner.text}</span>
      </p>
    </div>
  )
}
