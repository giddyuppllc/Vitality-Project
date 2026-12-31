'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Button, buttonClasses } from '@/components/ui/button'
import { Sparkles, Check, Zap, Shield, Package, Star, ArrowRight } from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
import { membershipClaims, PAID_TIERS, tierShortName, type PaidTier, type TierBenefitsMap } from '@/lib/membership-tiers'
import { formatPrice } from '@/lib/utils'
import { cards, contentBlock, defaultMembershipContent, fillTokens, list, str, type ContentValues, type MembershipContent } from '@/lib/site-content-defs'
const PERK_ICONS = [Zap, Package, Shield, Star]

/**
 * Every figure on this page comes from the LIVE tier values (defaults in
 * lib/membership-tiers.ts plus the admin's edits at /admin/membership),
 * passed in by page.tsx — so it can never promise more than checkout gives.
 */
const PLAN_ID: Record<PaidTier, string> = { CLUB: 'club', PLUS: 'plus', PREMIUM: 'premium' }

const dollars = (cents: number) => (cents % 100 === 0 ? `$${cents / 100}` : formatPrice(cents))
const joinAnd = (xs: string[]) => xs.join(' and ')

export function buildPlans(tiers: TierBenefitsMap, copy: ContentValues = contentBlock('membership.plans')!.defaults) {
  const popularTier = str(copy, 'popularTier')
  const badge = (t: PaidTier) => str(copy, `badge${t}`) || null
  const voucherNote = str(copy, 'voucherNote') || undefined
  const club = tiers.CLUB
  const plus = tiers.PLUS
  const premium = tiers.PREMIUM
  // "1 free product voucher every month"; the top tier carries the note that
  // vouchers exclude stacks and supplies (the terms below spell it out).
  const vouchers = (n: number, note?: string) =>
    n > 0 ? [`${n} free product voucher${n === 1 ? '' : 's'} every month${note ? `, ${note}` : ''}`] : []
  // Supplies are listed once, on the first tier that includes them; higher
  // tiers carry them through "Everything in …".
  const supplies = (has: boolean, below: boolean) => (has && !below ? ['Member-exclusive supplies and promos'] : [])
  const all = [
    {
      tier: 'CLUB' as const,
      name: club.label,
      savings: badge('CLUB'),
      desc: club.tagline,
      popular: popularTier === 'CLUB',
      features: [
        `${club.label} tier pricing with participating partners`,
        ...vouchers(club.freePeptideCreditsPerPeriod),
        ...supplies(club.freeBacAndSyringes, false),
        ...club.perks,
      ],
    },
    {
      tier: 'PLUS' as const,
      name: plus.label,
      savings: badge('PLUS'),
      desc: plus.tagline,
      popular: popularTier === 'PLUS',
      features: [
        `Everything in ${club.label}`,
        ...vouchers(plus.freePeptideCreditsPerPeriod),
        ...supplies(plus.freeBacAndSyringes, club.freeBacAndSyringes),
        ...plus.perks,
      ],
    },
    {
      tier: 'PREMIUM' as const,
      name: premium.label,
      savings: badge('PREMIUM'),
      desc: premium.tagline,
      popular: popularTier === 'PREMIUM',
      features: [
        `Everything in ${club.label} and ${plus.label}`,
        ...vouchers(premium.freePeptideCreditsPerPeriod, voucherNote),
        ...supplies(premium.freeBacAndSyringes, plus.freeBacAndSyringes || club.freeBacAndSyringes),
        ...premium.perks,
      ],
    },
  ]
  return all
    .filter((p) => tiers[p.tier].active)
    .map((p) => ({ ...p, id: PLAN_ID[p.tier], price: dollars(tiers[p.tier].monthlyPriceCents), period: '/mo' }))
}

/** The terms and bottom-line sentences, from the live values. */
export function buildTerms(tiers: TierBenefitsMap) {
  const open = PAID_TIERS.filter((t) => tiers[t].active)
  const credits = open.filter((t) => tiers[t].freePeptideCreditsPerPeriod > 0)
  const bac = open.filter((t) => tiers[t].freeBacAndSyringes)
  const ship = open.filter((t) => tiers[t].freeShipping)
  const SHORT = (t: PaidTier) => tierShortName(t, tiers[t].label)
  return {
    credits: credits
      .map((t, i) => {
        const n = tiers[t].freePeptideCreditsPerPeriod
        return i === 0
          ? `${SHORT(t)} includes ${n} free product voucher${n === 1 ? '' : 's'} per paid cycle`
          : `${SHORT(t)} includes ${n}`
      })
      .join('; '),
    supplies: joinAnd(bac.map((t) => SHORT(t))),
    shipping: joinAnd(ship.map((t) => SHORT(t))),
    bottom: [
      'Tier pricing on every order.',
      bac.length ? `Member-exclusive supplies from ${SHORT(bac[0])} up.` : '',
      credits.length ? `Free product vouchers every month on ${joinAnd(credits.map((t) => SHORT(t)))}.` : '',
      'Cancel anytime.',
    ]
      .filter(Boolean)
      .join(' '),
  }
}

type Plans = ReturnType<typeof buildPlans>

export function MembershipClient({ tiers, content }: { tiers: TierBenefitsMap; content?: MembershipContent }) {
  return (
    <Suspense fallback={<div className="max-w-6xl mx-auto px-4 py-16 text-white/40">Loading…</div>}>
      <MembershipPageInner tiers={tiers} content={content ?? defaultMembershipContent()} />
    </Suspense>
  )
}

function MembershipPageInner({ tiers, content }: { tiers: TierBenefitsMap; content: MembershipContent }) {
  const plans: Plans = buildPlans(tiers, content['membership.plans'])
  const terms = buildTerms(tiers)
  const claims = membershipClaims(tiers)
  // {token}s in the admin-edited copy, filled from the live tier values.
  const vars = { freeShippingTiers: claims.freeShippingTiers, suppliesTiers: terms.supplies, bottomLine: terms.bottom }
  const t = (block: keyof MembershipContent, key: string) => fillTokens(str(content[block], key), vars)
  const hero = content['membership.hero']
  const included = list(hero, 'included').map((x) => fillTokens(x, vars))
  const perks = cards(content['membership.perks'], 'cards').map((c, i) => ({
    icon: PERK_ICONS[i % PERK_ICONS.length],
    title: fillTokens(c.title, vars),
    desc: fillTokens(c.desc, vars),
  }))
  const plansCopy = content['membership.plans']
  const popularLabel = str(plansCopy, 'popularLabel')
  const PLAN_TO_TIER: Record<string, PaidTier> = Object.fromEntries(plans.map((p) => [p.id, p.tier]))
  const defaultPlan = plans.find((p) => p.id === 'plus')?.id ?? plans[0]?.id ?? 'plus'
  const router = useRouter()
  const params = useSearchParams()
  const { data: session, status } = useSession()
  const initialTier = (params.get('tier') ?? defaultPlan).toLowerCase()
  // Arrived from the members' clubhouse (vitalityproject.vip): same Zelle
  // flow, with a hand-off back to the clubhouse once it is done.
  const fromVip = params.get('from') === 'vip'
  // Clubhouse referral code (a member number); kept through the register round-trip.
  const refCode = (params.get('ref') ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 20)
  const vipUrl = (process.env.NEXT_PUBLIC_VIP_URL || 'https://vitalityproject.vip').replace(/\/+$/, '')
  const [selectedPlan, setSelectedPlan] = useState(
    initialTier in PLAN_TO_TIER ? initialTier : defaultPlan,
  )
  const [submitted, setSubmitted] = useState<{ orderNumber: string; total: number } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleJoin = async () => {
    setError('')
    if (status === 'loading') return

    // Not signed in — bounce to register, return here after with the tier preserved.
    if (!session?.user) {
      const next = encodeURIComponent(`/membership?tier=${selectedPlan}&autostart=1${fromVip ? '&from=vip' : ''}${refCode ? `&ref=${refCode}` : ''}`)
      router.push(`/auth/register?next=${next}`)
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/membership/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: PLAN_TO_TIER[selectedPlan], ...(refCode ? { ref: refCode } : {}) }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not start membership')
      if (fromVip && data.alreadyActive) {
        // Already a member on this level — straight back into the clubhouse.
        window.location.href = '/clubhouse'
        return
      }
      setSubmitted({
        orderNumber: data.orderNumber ?? '—',
        total: data.total ?? 0,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  // Auto-start subscribe after registration round-trip (?autostart=1)
  useEffect(() => {
    if (params.get('autostart') === '1' && session?.user && !submitted && !loading) {
      handleJoin()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user, params])

  if (submitted) {
    const planLabel = plans.find((p) => p.id === selectedPlan)?.name ?? 'Membership'
    const amount = `$${(submitted.total / 100).toFixed(2)}`
    return (
      <div className="max-w-2xl mx-auto px-4 py-24 text-center">
        <div className="glass rounded-3xl p-12">
          <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center mx-auto mb-6">
            <Check className="w-8 h-8 text-emerald-400" />
          </div>
          <h1 className="text-3xl font-bold mb-3">Invoice sent.</h1>
          <p className="text-white/70 mb-4 leading-relaxed">
            Your <strong className="text-white">{planLabel}</strong> membership invoice
            is on its way to your inbox. Send <strong className="text-white">{amount}</strong> via Zelle
            with memo <strong className="text-white">{submitted.orderNumber}</strong> and we'll activate
            you the moment funds clear (usually same day).
          </p>
          <p className="text-white/40 text-sm mb-8">
            Check your email for the Zelle send-to details. If you don't see it within a few minutes, look in spam.
          </p>
          {fromVip && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 mb-8 text-left" data-testid="vip-handoff">
              <p className="font-semibold text-white">Your Clubhouse is next.</p>
              <p className="text-sm text-white/60 mt-1 leading-relaxed">
                The moment your payment is confirmed, a welcome email brings you straight into the
                Clubhouse at vitalityproject.vip — sign in with this same email and password.
              </p>
              <a href={vipUrl} className="inline-block mt-3 text-sm font-semibold text-brand-300 hover:text-brand-200">
                Back to the Clubhouse →
              </a>
            </div>
          )}
          <Link href="/products" className={buttonClasses({ variant: 'secondary' })}>
              Browse the Catalog <ArrowRight className="w-4 h-4" />
            </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      {fromVip && (
        <div className="glass-subtle rounded-2xl px-5 py-3 mb-8 text-sm text-white/70 text-center" data-testid="vip-join-banner">
          Joining the Clubhouse — your level is selected below. Confirm it and we'll email your Zelle details.
        </div>
      )}
      {/* Header */}
      <div className="text-center mb-16">
        {t('membership.hero', 'kicker') && (
          <div className="inline-flex items-center gap-2 glass-subtle rounded-full px-4 py-1.5 text-sm text-brand-300 mb-6">
            <Sparkles className="w-3.5 h-3.5" />
            {t('membership.hero', 'kicker')}
          </div>
        )}
        <h1 className="text-4xl sm:text-5xl font-bold mb-4 leading-tight">
          {t('membership.hero', 'title')}
          {t('membership.hero', 'titleHighlight') && <> <span className="text-gradient">{t('membership.hero', 'titleHighlight')}</span></>}
        </h1>
        <p className="text-xl text-white/50 max-w-2xl mx-auto leading-relaxed mb-6">
          {t('membership.hero', 'intro')}
        </p>
        {included.length > 0 && (
          <div className="glass-subtle rounded-2xl p-5 max-w-xl mx-auto" data-testid="membership-included">
            {t('membership.hero', 'includedHeading') && (
              <h3 className="font-semibold text-white mb-3 text-sm uppercase tracking-wider">{t('membership.hero', 'includedHeading')}</h3>
            )}
            <div className="grid grid-cols-2 gap-3 text-sm text-white/60">
              {included.map((item, i) => (
                <div key={i} className="flex items-center gap-2"><Check className="w-4 h-4 text-brand-400 shrink-0" /> {item}</div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Plans */}
      <div id="plans" className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-20 scroll-mt-24">
        {plans.map((plan) => (
          <button
            key={plan.id}
            type="button"
            aria-pressed={selectedPlan === plan.id}
            onClick={() => setSelectedPlan(plan.id)}
            className={`glass rounded-2xl p-6 text-left transition-all relative ${
              selectedPlan === plan.id
                ? 'border-brand-400/50 ring-1 ring-brand-400/30'
                : ''
            }`}
          >
            {plan.popular && popularLabel && (
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-brand-500 text-white text-xs font-bold px-3 py-1 rounded-full">
                {popularLabel}
              </div>
            )}
            {plan.savings && (
              <span className="text-xs text-emerald-400 font-medium">{plan.savings}</span>
            )}
            <h3 className="text-xl font-bold mt-1">{plan.name}</h3>
            <div className="flex items-baseline gap-1 mt-2 mb-2">
              <span className="text-3xl font-bold text-white">{plan.price}</span>
              <span className="text-white/40 text-sm">{plan.period}</span>
            </div>
            <p className="text-sm text-white/40 mb-4">{plan.desc}</p>
            <ul className="space-y-2">
              {plan.features.map((f) => (
                <li key={f} className="flex items-start gap-2 text-sm text-white/60">
                  <Check className="w-4 h-4 text-brand-400 shrink-0 mt-0.5" />
                  {f}
                </li>
              ))}
            </ul>
            <div className="mt-5">
              <div className={`w-full py-2 rounded-xl text-center text-sm font-medium transition-all ${
                selectedPlan === plan.id
                  ? 'bg-brand-500 text-white'
                  : 'bg-white/5 text-white/40'
              }`}>
                {selectedPlan === plan.id ? 'Selected' : 'Select Plan'}
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Signup CTA */}
      <div className="max-w-lg mx-auto mb-20">
        <div className="glass rounded-3xl p-8">
          <h2 className="text-2xl font-bold text-center mb-2">{t('membership.plans', 'joinHeading')}</h2>
          <p className="text-center text-white/40 text-sm mb-6">
            {session?.user ? t('membership.plans', 'joinSignedIn') : t('membership.plans', 'joinSignedOut')}
          </p>

          {error && (
            <div className="glass rounded-xl p-3 mb-4 border border-red-500/30">
              <p className="text-sm text-red-400 text-center">{error}</p>
            </div>
          )}

          <Button onClick={handleJoin} size="lg" loading={loading} className="w-full">
            <Sparkles className="w-5 h-5" />
            Join as {plans.find(p => p.id === selectedPlan)?.name} Member
          </Button>
          {t('membership.plans', 'joinFootnote') && (
            <p className="text-xs text-white/25 text-center mt-4">{t('membership.plans', 'joinFootnote')}</p>
          )}
        </div>
      </div>

      {/* Member-exclusive supplies: shown, not spelled out */}
      {terms.supplies && <div className="glass rounded-3xl overflow-hidden mb-16 grid grid-cols-1 sm:grid-cols-[0.9fr_1.1fr] items-center" data-testid="member-supplies">
        <div className="relative aspect-square sm:aspect-auto sm:h-full min-h-[260px] bg-[#0b1020]">
          <Image
            src={str(content['membership.supplies'], 'image')}
            alt={t('membership.supplies', 'imageAlt')}
            fill
            sizes="(min-width: 640px) 40vw, 100vw"
            className="object-cover object-center scale-125"
          />
        </div>
        <div className="p-8 sm:p-10">
          {t('membership.supplies', 'kicker') && (
            <p className="text-xs uppercase tracking-[0.2em] text-brand-300 mb-3">{t('membership.supplies', 'kicker')}</p>
          )}
          <h2 className="text-2xl font-bold mb-3">{t('membership.supplies', 'heading')}</h2>
          <p className="text-white/55 leading-relaxed whitespace-pre-line">{t('membership.supplies', 'body')}</p>
        </div>
      </div>}

      {/* Perks Grid */}
      {perks.length > 0 && <div className="mb-16" data-testid="membership-perks">
        <h2 className="text-2xl font-bold text-center mb-8">{t('membership.perks', 'heading')}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {perks.map((perk) => (
            <div key={perk.title} className="glass rounded-2xl p-6">
              <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center mb-3">
                <perk.icon className="w-5 h-5 text-brand-400" />
              </div>
              <h3 className="font-semibold text-white mb-1">{perk.title}</h3>
              <p className="text-sm text-white/50 leading-relaxed">{perk.desc}</p>
            </div>
          ))}
        </div>
      </div>}

      {/* Bottom CTA */}
      <div className="glass rounded-3xl p-10 text-center">
        <h2 className="text-2xl font-bold mb-3">{t('membership.bottom', 'heading')}</h2>
        <p className="text-white/40 mb-6 max-w-md mx-auto whitespace-pre-line">
          {t('membership.bottom', 'body')}
        </p>
        {/* One <button>, not a <button> wrapping <Button>: nested buttons are
            invalid HTML, the browser re-parents them, and React threw
            hydration error #418 on every load of this page. */}
        <Button
          size="lg"
          onClick={() =>
            document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
        >
          <Sparkles className="w-5 h-5" />
          {t('membership.bottom', 'button')}
        </Button>
      </div>

      {/* Membership terms & rules */}
      <div className="mt-12 rounded-2xl border border-white/10 bg-dark-800/40 p-6 text-xs leading-relaxed text-white/45">
        <h2 className="text-sm font-semibold text-white/70 mb-3">Membership terms &amp; rules</h2>
        <ul className="space-y-2 list-disc pl-4">
          <li>
            <strong className="text-white/70">Billing.</strong> Memberships are billed monthly via
            Zelle. Your membership activates once payment is confirmed (usually same day) and renews
            every 30 days. We email an invoice each cycle with the Zelle send-to details and a memo
            to include with your payment.
          </li>
          <li>
            <strong className="text-white/70">Tier pricing.</strong> Your level’s pricing applies automatically to every order while
            your membership is active. Volume and stack savings are for retail shoppers and do not add on top of tier pricing.
          </li>
          {terms.credits && <li>
            <strong className="text-white/70">Free product vouchers.</strong> {terms.credits}. A voucher makes any single peptide
            free at checkout; vouchers do not apply to stacks, supplies or sample packs. Vouchers are use-it-or-lose-it: they
            reset at each renewal, do not roll over, and have no cash value.
          </li>}
          {terms.supplies && <li>
            <strong className="text-white/70">Member supplies.</strong> {terms.supplies} members get member-exclusive supplies
            added to every order at no charge.
          </li>}
          {terms.shipping && <li>
            <strong className="text-white/70">Free shipping.</strong> {terms.shipping} include free US
            priority shipping.
          </li>}
          <li>
            <strong className="text-white/70">Cancellation.</strong> Cancel anytime from your account.
            Your benefits and any unused credits remain active through the end of the paid cycle;
            payments already made are final and non-refundable.
          </li>
          <li>
            <strong className="text-white/70">Shipping.</strong> Orders ship within the United States
            only.
          </li>
        </ul>
        <p className="mt-4 text-white/35">
          Research use only. All products are sold strictly for laboratory and research purposes and
          are not for human or veterinary use, consumption, or for the diagnosis, treatment, cure, or
          prevention of any condition. Nothing on this page is medical advice.
        </p>
      </div>
    </div>
  )
}
