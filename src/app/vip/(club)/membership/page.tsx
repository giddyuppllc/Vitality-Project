import Link from 'next/link'
import { ArrowUpRight, Check, Crown, Gift, MessageSquareHeart, Store } from 'lucide-react'
import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireVipPage } from '@/lib/vip/page-gate'
import { getTierBenefits } from '@/lib/tier-benefits'
import { TIER_RANK } from '@/lib/vip/access'
import { LEVEL_TIERS, getLevelInclusions, inclusionsUpTo, type LevelTier } from '@/lib/vip/levels'
import { GLOBAL_LINKS } from '@/lib/vip/links'
import { getVipSetting } from '@/lib/vip/settings'
import { PageHeader, TierBadge } from '@/components/vip/ui'
import { formatPrice } from '@/lib/utils'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'My membership' }

const usd = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`

/** Every level opens these (no content row to derive them from). */
const EVERY_LEVEL = ['The Clubhouse community, spaces and member directory', 'The Academy, the Library and live sessions open to your level', 'Points for learning, training and showing up, spent in Rewards']

/**
 * The member's own membership, from the live records: level, status and
 * renewal, what the level opens in the Clubhouse (lib/vip/levels.ts — built
 * from the courses, monthly sessions, spaces and Team line the team set up),
 * the store perks at vitalityproject.global (live tier benefits), and what
 * each higher level adds. Billing stays on .global.
 */
export default async function MembershipPage() {
  const viewer = await requireVipPage('member')
  const [membership, tiers, inclusions, tz] = await Promise.all([
    prisma.membership.findUnique({ where: { userId: viewer.userId }, select: { tier: true, status: true, startedAt: true, paymentConfirmedAt: true, renewsAt: true } }),
    getTierBenefits(),
    getLevelInclusions(),
    getVipSetting('vip.timeZone'),
  ])
  const tier: MembershipTier = viewer.tier
  const level: LevelTier | null = tier === 'CLUB' || tier === 'PLUS' || tier === 'PREMIUM' ? tier : null
  const b = level ? tiers[level] : null
  const date = (d: Date | null | undefined) => (d ? d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: tz }) : null)
  const since = date(membership?.paymentConfirmedAt ?? membership?.startedAt)
  const renews = membership?.status === 'ACTIVE' ? date(membership.renewsAt) : null
  const mine = level ? inclusionsUpTo(inclusions, level) : []
  const higher = LEVEL_TIERS.filter((t) => tiers[t].active && TIER_RANK[t] > TIER_RANK[tier])

  const store = b
    ? [
        `${b.label} tier pricing with participating partners on every order`,
        b.freePeptideCreditsPerPeriod > 0 ? `${b.freePeptideCreditsPerPeriod} free product voucher${b.freePeptideCreditsPerPeriod === 1 ? '' : 's'} every month` : null,
        b.freeShipping ? 'Free shipping' : null,
        b.monthlyCreditCents > 0 ? `${usd(b.monthlyCreditCents)} store credit on the 1st of every month` : null,
        b.pointsMultiplierPct !== 100 ? `${b.pointsMultiplierPct / 100}× points on purchases` : null,
      ].filter((x): x is string => !!x)
    : []

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My membership" intro="Your level, what it opens in the Clubhouse and at vitalityproject.global, and what each level adds." />

      <section className="vip-surface-strong vip-premium mb-6 p-5 sm:p-6" aria-labelledby="level-h" data-testid="membership-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="vip-kicker">Your level</p>
            <h2 id="level-h" className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold">
              <Crown className="vip-gold h-6 w-6" aria-hidden="true" />
              {viewer.isAdmin && !level ? 'Team access' : tiers[tier].label}
            </h2>
            {b?.tagline && <p className="mt-1 text-sm text-white/65">{b.tagline}</p>}
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {b && b.monthlyPriceCents > 0 && (
                <div className="flex gap-2"><dt className="text-white/55">Price</dt><dd className="font-medium">{formatPrice(b.monthlyPriceCents)} / month</dd></div>
              )}
              {since && <div className="flex gap-2"><dt className="text-white/55">Member since</dt><dd className="font-medium">{since}</dd></div>}
              {renews && <div className="flex gap-2"><dt className="text-white/55">Renews</dt><dd className="font-medium">{renews}</dd></div>}
            </dl>
          </div>
          <a
            href={GLOBAL_LINKS.manageMembership()}
            className="vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 px-4 text-sm font-semibold hover:bg-white/[0.06]"
          >
            Manage at vitalityproject.global <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="vip-surface p-5" aria-labelledby="club-h">
          <h2 id="club-h" className="flex items-center gap-2 font-semibold">
            <MessageSquareHeart className="h-5 w-5 text-brand-300" aria-hidden="true" /> In the Clubhouse
          </h2>
          <ul className="mt-3 space-y-2 text-sm" data-testid="clubhouse-inclusions">
            {EVERY_LEVEL.map((l) => (
              <li key={l} className="flex gap-2 text-white/80"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />{l}</li>
            ))}
            {mine.map((i) => (
              <li key={`${i.tier}-${i.kind}-${i.label}`} className="flex gap-2 text-white/80">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />
                {i.href ? <Link href={i.href} className="vip-focus rounded hover:underline">{i.label}</Link> : i.label}
              </li>
            ))}
          </ul>
        </section>

        <section className="vip-surface p-5" aria-labelledby="store-h">
          <h2 id="store-h" className="flex items-center gap-2 font-semibold">
            <Store className="h-5 w-5 text-[#ead7a8]" aria-hidden="true" /> At vitalityproject.global
          </h2>
          {store.length > 0 ? (
            <ul className="mt-3 space-y-2 text-sm" data-testid="store-perks">
              {store.map((l) => (
                <li key={l} className="flex gap-2 text-white/80"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#ead7a8]" aria-hidden="true" />{l}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-white/65">Store perks follow your membership level at vitalityproject.global.</p>
          )}
          <a href={GLOBAL_LINKS.join()} className="vip-focus mt-4 inline-flex items-center gap-1.5 rounded text-sm font-semibold text-brand-300 hover:text-brand-200">
            Every store perk, level by level <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </section>
      </div>

      {higher.length > 0 && (
        <section className="mt-8" aria-labelledby="up-h">
          <h2 id="up-h" className="mb-3 text-lg font-semibold">More at a higher level</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {higher.map((t) => {
              const adds = inclusions[t].map((i) => i.label)
              const hb = tiers[t]
              return (
                <li key={t} className="vip-surface flex flex-col p-5" data-testid={`level-${t}`}>
                  <div className="flex items-center justify-between gap-2">
                    <TierBadge tier={t} />
                    <span className="text-sm font-semibold">{formatPrice(hb.monthlyPriceCents)} / month</span>
                  </div>
                  <ul className="mt-3 flex-1 space-y-1.5 text-sm">
                    {adds.map((l) => (
                      <li key={l} className="flex gap-2 text-white/75"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />{l}</li>
                    ))}
                    <li className="flex gap-2 text-white/75"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />{hb.label} tier pricing{hb.freeShipping ? ' and free shipping' : ''}</li>
                    {hb.freePeptideCreditsPerPeriod > 0 && (
                      <li className="flex gap-2 text-white/75"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />{hb.freePeptideCreditsPerPeriod} free product voucher{hb.freePeptideCreditsPerPeriod === 1 ? '' : 's'} every month</li>
                    )}
                    {hb.monthlyCreditCents > 0 && (
                      <li className="flex gap-2 text-white/75"><Gift className="mt-0.5 h-4 w-4 shrink-0 text-[#ead7a8]" aria-hidden="true" />{usd(hb.monthlyCreditCents)} store credit every month</li>
                    )}
                  </ul>
                  <a href={GLOBAL_LINKS.joinTier(t)} className="vip-focus mt-4 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">
                    Change to {hb.label} <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <p className="mt-8 text-sm text-white/60">
        Bring a friend in: your invite link is on <Link href="/rewards#refer" className="vip-focus rounded font-semibold text-brand-300 hover:text-brand-200">Rewards</Link>.
      </p>
    </div>
  )
}
