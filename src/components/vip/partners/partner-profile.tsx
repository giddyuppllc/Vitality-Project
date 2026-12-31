import { ExternalLink, Globe, Mail, MapPin, Phone, Store, Tag, Ticket } from 'lucide-react'
import type { MembershipTier } from '@prisma/client'
import type { TierLabels } from '@/lib/membership-tiers'
import { formatPrice } from '@/lib/utils'
import { renderLessonMarkdown } from '@/lib/vip/text'
import { valueHeadline, type MemberOffer, type PartnerPage, type TierOfferValue } from '@/lib/vip/partner-network'
import { PartnerCodeButton } from '@/components/vip/rewards/partner-code'
import { CopyCode } from './copy-code'

/**
 * A participating partner's profile as a member on `tier` sees it — used by
 * the clubhouse page (/rewards/partners/<slug>) and the admin "preview as a
 * level" page. `asset` rewrites uploaded media URLs (the admin host serves
 * them through its own route). Plain Tailwind only, so it renders the same
 * inside the admin shell.
 */
export function PartnerProfileView({
  page,
  tier,
  labels,
  asset = (u) => u,
  balance = null,
}: {
  page: PartnerPage
  tier: MembershipTier
  labels: TierLabels
  asset?: (url: string) => string
  /** Points balance — shows the existing "Use points here" button when the partner accepts points. */
  balance?: number | null
}) {
  const { partner: p, profile, gallery, socials, products, offers, video } = page
  const own = offers.filter((o) => o.mine)
  const upsell = offers.filter((o) => !o.mine)
  const location = profile?.location ?? p.address
  return (
    <article className="space-y-6" data-testid="partner-profile">
      <header className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
        {profile?.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- admin-set cover (members-only media or https)
          <img src={asset(profile.coverUrl)} alt="" className="h-44 w-full object-cover sm:h-60" />
        )}
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/10 bg-white/[0.06]">
            {p.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- admin-set logo
              <img src={asset(p.logoUrl)} alt="" className="h-full w-full object-cover" />
            ) : (
              <Store className="h-6 w-6 text-brand-200" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            {p.category && <p className="text-xs font-semibold uppercase tracking-wider text-brand-200">{p.category}</p>}
            <h2 className="text-2xl font-bold">{p.name}</h2>
            {profile?.tagline && <p className="mt-1 text-white/70">{profile.tagline}</p>}
          </div>
          {balance !== null && p.allowRedemption && tier !== 'NONE' && (
            <PartnerCodeButton partnerId={p.id} partnerName={p.name} balance={balance} />
          )}
        </div>
      </header>

      <section aria-labelledby="pp-offers" className="space-y-3">
        <h3 id="pp-offers" className="text-lg font-semibold">Your {labels[tier] ?? 'member'} pricing</h3>
        {own.length === 0 ? (
          <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm text-white/60">
            {upsell.length ? 'This partner’s member pricing starts at a higher level — see below.' : 'No member offers right now.'}
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {own.map((o) => (
              <li key={o.id}>
                <OfferCard offer={o} labels={labels} />
              </li>
            ))}
          </ul>
        )}
        {(p.earnPointsPerDollar > 0 || p.allowRedemption) && (
          <ul className="flex flex-wrap gap-2 text-xs font-semibold">
            {p.earnPointsPerDollar > 0 && (
              <li className="rounded-full border border-emerald-300/30 bg-emerald-300/10 px-2.5 py-0.5 text-emerald-100">Earn {p.earnPointsPerDollar} pts per $1 with your member card</li>
            )}
            {p.allowRedemption && <li className="rounded-full border border-brand-300/30 bg-brand-500/15 px-2.5 py-0.5 text-brand-100">Spend points here</li>}
          </ul>
        )}
      </section>

      {upsell.length > 0 || own.some((o) => o.higher.length) ? (
        <section aria-labelledby="pp-higher" className="rounded-2xl border border-amber-300/20 bg-amber-300/[0.04] p-5">
          <h3 id="pp-higher" className="font-semibold text-amber-100">More at higher levels</h3>
          <ul className="mt-2 space-y-1.5 text-sm text-white/75" data-testid="partner-upsell">
            {offers.flatMap((o) =>
              o.higher.map((h) => (
                <li key={`${o.id}-${h.tier}`}>
                  <span className="font-semibold text-white">{labels[h.tier]}</span>: {o.title} — {valueHeadline(h)}
                </li>
              )),
            )}
          </ul>
          <a href="/membership" className="vip-focus mt-3 inline-flex items-center gap-1 rounded text-sm font-semibold text-brand-200 hover:text-brand-100">
            Compare levels
          </a>
        </section>
      ) : null}

      {profile?.synopsis && (
        <section aria-labelledby="pp-about">
          <h3 id="pp-about" className="text-lg font-semibold">About {p.name}</h3>
          <div className="vip-prose mt-1 text-white/80 [&_li]:ml-5 [&_ol]:list-decimal [&_p]:my-2 [&_ul]:list-disc" dangerouslySetInnerHTML={{ __html: renderLessonMarkdown(profile.synopsis) }} />
        </section>
      )}
      {!profile?.synopsis && p.description && <p className="whitespace-pre-line text-white/75">{p.description}</p>}

      {video && (
        <section aria-label="Video">
          {video.kind === 'file' ? (
            <video src={video.src} controls preload="metadata" playsInline className="aspect-video w-full rounded-2xl border border-white/10 bg-black" />
          ) : (
            <iframe
              src={video.src}
              title={`${p.name} video`}
              className="aspect-video w-full rounded-2xl border border-white/10"
              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              loading="lazy"
            />
          )}
        </section>
      )}

      {gallery.length > 0 && (
        <section aria-labelledby="pp-gallery">
          <h3 id="pp-gallery" className="text-lg font-semibold">Gallery</h3>
          <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {gallery.map((g) => (
              <li key={g.url}>
                <figure>
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin-set gallery image */}
                  <img src={asset(g.url)} alt={g.caption ?? ''} className="aspect-[4/3] w-full rounded-xl object-cover" loading="lazy" />
                  {g.caption && <figcaption className="mt-1 text-xs text-white/55">{g.caption}</figcaption>}
                </figure>
              </li>
            ))}
          </ul>
        </section>
      )}

      {products.length > 0 && (
        <section aria-labelledby="pp-products">
          <h3 id="pp-products" className="text-lg font-semibold">Products & services</h3>
          <ul className="mt-2 grid gap-3 sm:grid-cols-2">
            {products.map((x) => (
              <li key={x.id} className="flex gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                {x.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- admin-set product image
                  <img src={asset(x.imageUrl)} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" loading="lazy" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold">{x.name}</p>
                  {x.description && <p className="mt-0.5 text-sm text-white/65">{x.description}</p>}
                  {x.linkUrl && (
                    <a href={x.linkUrl} target="_blank" rel="noopener noreferrer" className="vip-focus mt-1 inline-flex items-center gap-1 rounded text-sm text-brand-200 hover:text-brand-100">
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> View
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(location || p.website || profile?.contactEmail || profile?.contactPhone || socials.length > 0) && (
        <section aria-labelledby="pp-contact" className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <h3 id="pp-contact" className="font-semibold">Contact</h3>
          <ul className="mt-2 space-y-1.5 text-sm text-white/70">
            {location && (
              <li className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-white/45" aria-hidden="true" /> {location}
              </li>
            )}
            {p.website && (
              <li className="flex items-center gap-2">
                <Globe className="h-4 w-4 shrink-0 text-white/45" aria-hidden="true" />
                <a href={p.website} target="_blank" rel="noopener noreferrer" className="vip-focus rounded text-brand-200 hover:text-brand-100">{p.website.replace(/^https?:\/\//, '')}</a>
              </li>
            )}
            {profile?.contactEmail && (
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-white/45" aria-hidden="true" />
                <a href={`mailto:${profile.contactEmail}`} className="vip-focus rounded text-brand-200 hover:text-brand-100">{profile.contactEmail}</a>
              </li>
            )}
            {profile?.contactPhone && (
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-white/45" aria-hidden="true" />
                <a href={`tel:${profile.contactPhone.replace(/[^\d+]/g, '')}`} className="vip-focus rounded text-brand-200 hover:text-brand-100">{profile.contactPhone}</a>
              </li>
            )}
          </ul>
          {socials.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {socials.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="vip-focus inline-flex min-h-[36px] items-center rounded-full border border-white/10 px-3 text-xs font-semibold text-white/75 hover:bg-white/[0.06]">
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </article>
  )
}

const REDEEM_LABEL: Record<MemberOffer['redeemMethod'], string> = {
  ONLINE: 'Use online',
  CODE: 'Use the code at checkout',
  IN_PERSON: 'Show your member card in person',
}

function ValueLine({ v }: { v: TierOfferValue }) {
  if (!v.items.length) return <p className="text-2xl font-bold text-white">{valueHeadline(v)}</p>
  return (
    <ul className="space-y-1 text-sm">
      {v.items.map((it) => (
        <li key={`${it.name}-${it.sku ?? ''}`} className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-white/85">
            {it.name}
            {it.sku && <span className="ml-1 text-xs text-white/45">{it.sku}</span>}
          </span>
          <span className="font-semibold text-white">
            {it.priceCents !== null ? (
              <>
                {it.regularCents !== null && it.regularCents > it.priceCents && <s className="mr-1.5 text-xs font-normal text-white/45">{formatPrice(it.regularCents)}</s>}
                {formatPrice(it.priceCents)}
              </>
            ) : (
              `${it.percent}% off`
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}

function OfferCard({ offer: o }: { offer: MemberOffer; labels: TierLabels }) {
  const mine = o.mine!
  return (
    <div className="flex h-full flex-col rounded-2xl border border-brand-300/25 bg-brand-500/[0.07] p-4" data-testid="member-offer">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand-200">
        <Tag className="h-3.5 w-3.5" aria-hidden="true" /> {o.title}
      </p>
      <div className="mt-2">
        <ValueLine v={mine} />
      </div>
      {mine.note && <p className="mt-1 text-sm text-white/70">{mine.note}</p>}
      {o.description && <p className="mt-2 whitespace-pre-line text-sm text-white/70">{o.description}</p>}
      <div className="mt-auto space-y-2 pt-3">
        <p className="flex items-center gap-1.5 text-xs text-white/55">
          <Ticket className="h-3.5 w-3.5" aria-hidden="true" /> {REDEEM_LABEL[o.redeemMethod]}
          {o.endsAt && <> · until {new Date(o.endsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</>}
        </p>
        {mine.code && <CopyCode code={mine.code} />}
        {o.redeemMethod === 'ONLINE' && o.redeemUrl && (
          <a href={o.redeemUrl} target="_blank" rel="noopener noreferrer" className="vip-focus inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-500 px-3.5 text-sm font-semibold text-white hover:bg-brand-600">
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Shop with your pricing
          </a>
        )}
        {o.terms && <p className="whitespace-pre-line text-xs text-white/45">{o.terms}</p>}
      </div>
    </div>
  )
}
