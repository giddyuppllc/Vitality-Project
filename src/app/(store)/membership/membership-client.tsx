'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Button, buttonClasses } from '@/components/ui/button'
import { Sparkles, Check, Zap, Shield, Package, Star, ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { membershipClaims, PAID_TIERS, tierShortName, type PaidTier, type TierBenefitsMap } from '@/lib/membership-tiers'
import { formatPrice } from '@/lib/utils'
import { CardTokenForm } from '@/components/card-token-form'

/**
 * Every figure on this page comes from the LIVE tier values (defaults in
 * lib/membership-tiers.ts plus the admin's edits at /admin/membership),
 * passed in by page.tsx — so it can never promise more than checkout gives.
 */
const PLAN_ID: Record<PaidTier, string> = { CLUB: 'club', PLUS: 'plus', PREMIUM: 'premium' }

const dollars = (cents: number) => (cents % 100 === 0 ? `$${cents / 100}` : formatPrice(cents))
const joinAnd = (xs: string[]) => xs.join(' and ')

export function buildPlans(tiers: TierBenefitsMap) {
  const club = tiers.CLUB
  const plus = tiers.PLUS
  const premium = tiers.PREMIUM
  const peptides = (n: number, word: string) => (n > 0 ? [`${n} free ${n === 1 ? word : `${word}s`} every month`] : [])
  const all = [
    {
      tier: 'CLUB' as const,
      name: club.label,
      savings: null as string | null,
      desc: 'Like Costco for peptides — base membership',
      popular: false,
      features: [
        `${club.permanentDiscountPct}% permanent discount on every order`,
        ...peptides(club.freePeptideCreditsPerPeriod, 'peptide'),
        ...(club.freeBacAndSyringes ? ['BAC water + syringes included'] : []),
        'First access to new product drops',
        'Members-only monthly discount drops',
        'Members-only newsletter',
        'Priority support',
      ],
    },
    {
      tier: 'PLUS' as const,
      name: plus.label,
      savings: 'Save more',
      desc: 'Subscription box — peptides delivered with perks',
      popular: true,
      features: [
        `Everything in ${club.label}`,
        `${plus.permanentDiscountPct}% permanent discount`,
        ...peptides(plus.freePeptideCreditsPerPeriod, 'peptide coupon'),
        ...(plus.freeBacAndSyringes ? ['BAC water + syringes included'] : []),
        'Free sample list — first picks of new releases',
        'Access to newest research compounds',
        'Peptide care package each shipment',
      ],
    },
    {
      tier: 'PREMIUM' as const,
      name: premium.label,
      savings: 'Best value',
      desc: 'White-glove tier — everything you need, no friction',
      popular: false,
      features: [
        `Everything in ${plus.label}`,
        `${premium.permanentDiscountPct}% permanent discount`,
        ...peptides(premium.freePeptideCreditsPerPeriod, 'peptide'),
        ...(premium.freeBacAndSyringes ? ['BAC water + syringes free with every order'] : []),
        'We roll the red tape — concierge service',
        'Exclusive premium-only stacks',
        'Direct line to the team',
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
  const counts = credits.map((t) => tiers[t].freePeptideCreditsPerPeriod)
  const lo = Math.min(...counts)
  const hi = Math.max(...counts)
  return {
    discounts: open.map((t) => `${SHORT(t)} ${tiers[t].permanentDiscountPct}%`).join(', '),
    credits: credits
      .map((t, i) => {
        const n = tiers[t].freePeptideCreditsPerPeriod
        return i === 0 ? `${SHORT(t)} includes ${n} free peptide credit${n === 1 ? '' : 's'} per paid cycle` : `${SHORT(t)} includes ${n}`
      })
      .join('; '),
    supplies: joinAnd(bac.map((t) => SHORT(t))),
    shipping: joinAnd(ship.map((t) => SHORT(t))),
    bottom: [
      'Discounts on every order.',
      bac.length ? `Free bac water + syringes on ${SHORT(bac[0])}.` : '',
      credits.length
        ? `${lo === hi ? lo : `${lo}–${hi}`} free peptide${hi === 1 ? '' : 's'} each cycle on ${credits.map((t) => SHORT(t)).join(' / ')}.`
        : '',
      'Cancel anytime.',
    ]
      .filter(Boolean)
      .join(' '),
  }
}

type Plans = ReturnType<typeof buildPlans>

export function MembershipClient({ tiers, cardTokenUrl = null }: { tiers: TierBenefitsMap; cardTokenUrl?: string | null }) {
  return (
    <Suspense fallback={<div className="max-w-6xl mx-auto px-4 py-16 text-white/40">Loading…</div>}>
      <MembershipPageInner tiers={tiers} cardTokenUrl={cardTokenUrl} />
    </Suspense>
  )
}

function MembershipPageInner({ tiers, cardTokenUrl }: { tiers: TierBenefitsMap; cardTokenUrl: string | null }) {
  const plans: Plans = buildPlans(tiers)
  const terms = buildTerms(tiers)
  const claims = membershipClaims(tiers)
  const perks = [
    { icon: Zap, title: 'Member Pricing', desc: `Up to ${claims.maxDiscountPct}% off every single order, every month. The more you commit, the more you save.` },
    { icon: Package, title: 'Free Shipping', desc: `${claims.freeShippingTiers} include free shipping.` },
    { icon: Shield, title: 'First Access', desc: "New compounds and stacks drop to members first. The public waits. You don't." },
    { icon: Star, title: 'Member-Only Products', desc: 'Exclusive formulations and stack configurations only available to active members.' },
  ]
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
  // Card (QuickBooks Payments) is a choice only when the server offered it.
  const cardOn = !!cardTokenUrl
  const [method, setMethod] = useState<'card' | 'zelle'>(cardOn && params.get('method') !== 'zelle' ? 'card' : 'zelle')
  const byCard = cardOn && method === 'card'
  const [submitted, setSubmitted] = useState<{ orderNumber: string; total: number; paid?: boolean } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleJoin = async () => {
    setError('')
    if (status === 'loading') return

    // Not signed in — bounce to register, return here after with the tier preserved.
    if (!session?.user) {
      // Card signups come back to the card form (no autostart: the card is entered after sign-in).
      const next = encodeURIComponent(`/membership?tier=${selectedPlan}${byCard ? '&method=card' : '&autostart=1'}${fromVip ? '&from=vip' : ''}${refCode ? `&ref=${refCode}` : ''}`)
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

  // Card signup: the token from Intuit, then one call that saves the card and charges it.
  const joinByCard = async (cardToken: string): Promise<string | null> => {
    const res = await fetch('/api/membership/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier: PLAN_TO_TIER[selectedPlan], paymentMethod: 'card', cardToken, ...(refCode ? { ref: refCode } : {}) }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return data.error || 'Could not take the payment'
    if (fromVip && data.alreadyActive) {
      window.location.href = '/clubhouse'
      return null
    }
    setSubmitted({ orderNumber: data.orderNumber ?? '—', total: data.total ?? 0, paid: !!data.paid || !!data.alreadyActive })
    return null
  }

  // Auto-start subscribe after registration round-trip (?autostart=1)
  useEffect(() => {
    if (params.get('autostart') === '1' && params.get('method') !== 'card' && session?.user && !submitted && !loading) {
      handleJoin()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user, params])

  if (submitted?.paid) {
    const planLabel = plans.find((p) => p.id === selectedPlan)?.name ?? 'Membership'
    return (
      <div className="max-w-2xl mx-auto px-4 py-24 text-center" data-testid="card-paid">
        <div className="glass rounded-3xl p-12">
          <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center mx-auto mb-6">
            <Check className="w-8 h-8 text-emerald-400" />
          </div>
          <h1 className="text-3xl font-bold mb-3">You&rsquo;re in.</h1>
          <p className="text-white/70 mb-4 leading-relaxed">
            Your <strong className="text-white">{planLabel}</strong> membership is active. We charged{' '}
            <strong className="text-white">${(submitted.total / 100).toFixed(2)}</strong> to your card and emailed a
            receipt. It renews monthly on the same card — change the card, switch to Zelle or cancel anytime from your account.
          </p>
          <div className="flex flex-wrap justify-center gap-3 mt-8">
            {fromVip ? (
              <a href="/clubhouse" className={buttonClasses({})}>Enter the Clubhouse <ArrowRight className="w-4 h-4" /></a>
            ) : (
              <Link href="/products" className={buttonClasses({})}>Start shopping <ArrowRight className="w-4 h-4" /></Link>
            )}
            <Link href="/account/membership" className={buttonClasses({ variant: 'secondary' })}>
              Your membership
            </Link>
          </div>
        </div>
      </div>
    )
  }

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
        <div className="inline-flex items-center gap-2 glass-subtle rounded-full px-4 py-1.5 text-sm text-brand-300 mb-6">
          <Sparkles className="w-3.5 h-3.5" />
          Memberships — Live now
        </div>
        <h1 className="text-4xl sm:text-5xl font-bold mb-4 leading-tight">
          Vitalize Your <span className="text-gradient">Project</span>
        </h1>
        <p className="text-xl text-white/50 max-w-2xl mx-auto leading-relaxed mb-6">
          Pay less. Get more. Every month. Members unlock exclusive discounts, priority access to new products, and benefits you won't find anywhere else.
        </p>
        <div className="glass-subtle rounded-2xl p-5 max-w-xl mx-auto">
          <h3 className="font-semibold text-white mb-3 text-sm uppercase tracking-wider">What's included</h3>
          <div className="grid grid-cols-2 gap-3 text-sm text-white/60">
            <div className="flex items-center gap-2"><Check className="w-4 h-4 text-brand-400 shrink-0" /> Up to {claims.maxDiscountPct}% off every order</div>
            <div className="flex items-center gap-2"><Check className="w-4 h-4 text-brand-400 shrink-0" /> Free shipping with {claims.freeShippingTiers}</div>
            <div className="flex items-center gap-2"><Check className="w-4 h-4 text-brand-400 shrink-0" /> Member-only products</div>
            <div className="flex items-center gap-2"><Check className="w-4 h-4 text-brand-400 shrink-0" /> Early access to new drops</div>
            <div className="flex items-center gap-2"><Check className="w-4 h-4 text-brand-400 shrink-0" /> Exclusive stacks & bundles</div>
            <div className="flex items-center gap-2"><Check className="w-4 h-4 text-brand-400 shrink-0" /> Priority customer support</div>
          </div>
        </div>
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
            {plan.popular && (
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-brand-500 text-white text-xs font-bold px-3 py-1 rounded-full">
                Most Popular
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
          <h2 className="text-2xl font-bold text-center mb-2">Join now</h2>
          {cardOn && (
            <div className="grid grid-cols-2 gap-2 mb-5" role="radiogroup" aria-label="Payment method" data-testid="pay-method">
              {(['card', 'zelle'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={`px-3 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                    method === m ? 'border-brand-400/60 bg-brand-500/15 text-white' : 'border-white/10 text-white/50 hover:text-white'
                  }`}
                >
                  {m === 'card' ? 'Card' : 'Zelle'}
                </button>
              ))}
            </div>
          )}
          <p className="text-center text-white/40 text-sm mb-6">
            {byCard
              ? session?.user
                ? 'Your membership starts the moment the card is charged, and renews monthly on the same card.'
                : 'Choose a plan above, then create an account (30 seconds) and enter your card — active the moment it is charged.'
              : session?.user
                ? "You're signed in — pick a plan above and tap join. We'll email Zelle instructions and activate you the moment funds clear."
                : "Choose a plan above, then create an account (30 seconds) and we'll email Zelle instructions to activate your membership."}
          </p>

          {error && (
            <div className="glass rounded-xl p-3 mb-4 border border-red-500/30">
              <p className="text-sm text-red-400 text-center">{error}</p>
            </div>
          )}

          {byCard && session?.user && cardTokenUrl ? (
            <CardTokenForm
              tokenUrl={cardTokenUrl}
              submitLabel={`Pay ${plans.find((p) => p.id === selectedPlan)?.price ?? ''} and join ${plans.find((p) => p.id === selectedPlan)?.name ?? ''}`.trim()}
              onToken={joinByCard}
              note="Charged monthly through QuickBooks Payments. Cancel anytime."
            />
          ) : (
            <>
              <Button onClick={handleJoin} size="lg" loading={loading} className="w-full">
                <Sparkles className="w-5 h-5" />
                Join as {plans.find(p => p.id === selectedPlan)?.name} Member
              </Button>
              <p className="text-xs text-white/25 text-center mt-4">
                {byCard
                  ? 'Card charged monthly. Membership activates the moment it is charged.'
                  : 'Pay via Zelle. Membership activates as soon as funds clear.'}
              </p>
            </>
          )}
        </div>
      </div>

      {/* Perks Grid */}
      <div className="mb-16">
        <h2 className="text-2xl font-bold text-center mb-8">What Members Get</h2>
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
      </div>

      {/* Bottom CTA */}
      <div className="glass rounded-3xl p-10 text-center">
        <h2 className="text-2xl font-bold mb-3">Pick your plan and join in 60 seconds.</h2>
        <p className="text-white/40 mb-6 max-w-md mx-auto">
          {terms.bottom}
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
          Choose a plan
        </Button>
      </div>

      {/* Membership terms & rules */}
      <div className="mt-12 rounded-2xl border border-white/10 bg-dark-800/40 p-6 text-xs leading-relaxed text-white/45">
        <h2 className="text-sm font-semibold text-white/70 mb-3">Membership terms &amp; rules</h2>
        <ul className="space-y-2 list-disc pl-4">
          <li>
            <strong className="text-white/70">Billing.</strong> {cardOn ? (
              <>Memberships are billed monthly by card or Zelle. Paying by card, your membership
              activates the moment the card is charged and the same card is charged automatically
              every 30 days. Paying by Zelle, your membership activates once payment is confirmed
              (usually same day) and we email an invoice each cycle with the Zelle send-to details
              and a memo to include with your payment.</>
            ) : (
              <>Memberships are billed monthly via
            Zelle. Your membership activates once payment is confirmed (usually same day) and renews
            every 30 days. We email an invoice each cycle with the Zelle send-to details and a memo
            to include with your payment.</>
            )}
          </li>
          <li>
            <strong className="text-white/70">Member discount.</strong> Your tier discount ({terms.discounts}) applies automatically to every order while your membership is
            active.
          </li>
          {terms.credits && <li>
            <strong className="text-white/70">Free peptide credits.</strong> {terms.credits}. A credit makes any single peptide free
            at checkout (excludes stacks, supplies, and sample packs). Credits are use-it-or-lose-it —
            they reset at each renewal, do not roll over, and have no cash value.
          </li>}
          {terms.supplies && <li>
            <strong className="text-white/70">Free supplies.</strong> {terms.supplies} members get
            free bacteriostatic water + syringes auto-added to every order.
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
