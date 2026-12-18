import { ExternalLink } from 'lucide-react'
import { formatPrice } from '@/lib/utils'
import { shopHref, type StoreOffer } from '@/lib/vip/peptides'

/** Store price as this member pays it: regular struck in red, member price beside it. */
export function OfferPrice({ offer, size = 'md' }: { offer: StoreOffer; size?: 'md' | 'lg' }) {
  const saving = offer.isMember && offer.member < offer.list
  const big = size === 'lg' ? 'text-3xl' : 'text-lg'
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" data-testid="offer-price">
      {offer.sizes.length > 1 && <span className="text-[11px] uppercase tracking-wider text-white/50">from</span>}
      {saving && (
        <span className="text-sm text-white/55 line-through decoration-red-500 decoration-2" aria-label={`Regular price ${formatPrice(offer.list)}`}>
          {formatPrice(offer.list)}
        </span>
      )}
      <span className={`${big} font-bold ${saving ? 'text-emerald-300' : 'text-white'}`}>{formatPrice(offer.member)}</span>
      {saving && <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/80">Member price</span>}
    </div>
  )
}

export function ShopLink({ slug, className }: { slug: string; className?: string }) {
  return (
    <a
      href={shopHref(slug)}
      className={
        className ??
        'vip-focus inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600'
      }
    >
      View at The Vitality Project <ExternalLink className="h-4 w-4" aria-hidden="true" />
    </a>
  )
}
