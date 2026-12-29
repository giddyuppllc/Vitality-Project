'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Sparkles, Lock, Loader2, ShoppingBag, MapPin, Plus } from 'lucide-react'
import { useCart } from '@/hooks/useCart'
import { NoRefundsNotice } from '@/components/store/no-refunds-notice'
import { UsOnlyNotice } from '@/components/store/us-only-notice'
import { DiscountCodeField } from '@/components/store/discount-code-field'
import { useAppliedDiscount } from '@/hooks/useAppliedDiscount'
import type { DiscountPreview } from '@/lib/checkout-discount'

interface SavedAddress {
  id: string
  name: string
  line1: string
  line2: string | null
  city: string
  state: string
  zip: string
  isDefault: boolean
}

const US_STATES = [
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS',
  'KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY',
  'NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV',
  'WI','WY','DC','PR',
]

function formatPrice(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

interface PricedCart {
  lines: Array<{
    productId: string
    variantId: string | null
    name: string
    slug: string
    unitPrice: number
    quantity: number
    lineTotal: number
    available: boolean
  }>
  subtotal: number
  bundle: { qualifyingCount: number; discountCents: number; tierLabel: string | null; discountPct: number; nextTier: { remaining: number; pct: number } | null }
  member: { tier: string; discountCents: number; peptideCreditsApplied?: number; creditDiscountCents?: number }
  promo?: { discountCents: number; labels: string[] }
  stacks?: { discountCents: number; applied: Array<{ slug: string; name: string; sets: number; discountCents: number }> }
  totalDiscount: number
  total: number
  unavailableCount: number
}

export default function CheckoutPage() {
  const router = useRouter()
  const { data: session, status: sessionStatus } = useSession()
  const items = useCart((s) => s.items)
  const clearCart = useCart((s) => s.clearCart)

  // Authoritative cart numbers come from /api/cart — never from the client.
  // Cart items in localStorage carry only refs (productId/variantId/quantity).
  const [cart, setCart] = useState<PricedCart | null>(null)
  useEffect(() => {
    if (items.length === 0) {
      setCart(null)
      return
    }
    let cancelled = false
    void fetch('/api/cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId ?? null,
          quantity: i.quantity,
        })),
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PricedCart | null) => {
        if (cancelled) return
        setCart(data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [items.length, items.map((i) => `${i.productId}|${i.variantId}|${i.quantity}`).join(',')])

  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [line1, setLine1] = useState('')
  const [line2, setLine2] = useState('')
  const [city, setCity] = useState('')
  const [state, setState] = useState('')
  const [zip, setZip] = useState('')
  // Discount code: applied on the cart or here (DiscountCodeField), checked
  // against this cart by /api/cart/discount, and validated again on submit.
  const [codePreview, setCodePreview] = useState<DiscountPreview | null>(null)
  const [codeDraft, setCodeDraft] = useState('')
  const clearAppliedCode = useAppliedDiscount((s) => s.setCode)

  // Saved addresses (signed-in shoppers). The default is preselected; 'new'
  // shows the form. Only the id is sent — the server re-reads the address
  // and refuses an id that isn't this shopper's.
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([])
  const [addressChoice, setAddressChoice] = useState<string>('new')
  const [saveAddress, setSaveAddress] = useState(true)
  useEffect(() => {
    if (!session?.user?.id) {
      setSavedAddresses([])
      setAddressChoice('new')
      return
    }
    let cancelled = false
    fetch('/api/account/addresses')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: SavedAddress[]) => {
        if (cancelled || !Array.isArray(rows)) return
        setSavedAddresses(rows)
        if (rows.length > 0) setAddressChoice((rows.find((a) => a.isDefault) ?? rows[0]).id)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [session?.user?.id])
  const usingSaved = addressChoice !== 'new' && savedAddresses.some((a) => a.id === addressChoice)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Loyalty points redemption state — fetched once on auth, applied at submit.
  const [loyaltyBalance, setLoyaltyBalance] = useState<number>(0)
  const [pointsToRedeem, setPointsToRedeem] = useState<number>(0)
  const [redeemCapPct, setRedeemCapPct] = useState<number>(0)
  useEffect(() => {
    if (!session?.user?.id) return
    let cancelled = false
    fetch('/api/account/loyalty')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return
        setLoyaltyBalance(data.points ?? 0)
        setRedeemCapPct(data.redeemCapPct ?? 0)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [session?.user?.id])

  // Store credit (monthly member rewards, refunds, grants) — spent on the
  // Zelle order by default; the server re-checks the balance atomically.
  const [creditBalance, setCreditBalance] = useState<number>(0)
  const [useCredit, setUseCredit] = useState<boolean>(true)
  useEffect(() => {
    if (!session?.user?.id) return
    let cancelled = false
    fetch('/api/account/credits')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return
        setCreditBalance(data.storeCredit?.balance ?? 0)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [session?.user?.id])

  useEffect(() => {
    if (session?.user?.name && !name) setName(session.user.name)
  }, [session?.user?.name, name])

  useEffect(() => {
    if (session?.user?.email && !email) setEmail(session.user.email)
  }, [session?.user?.email, email])

  // All numbers below are pulled straight from /api/cart (server-authoritative).
  // No client-side fallback math — if `cart` is null the UI shows a loader.
  const subtotal = cart?.subtotal ?? 0
  const discount = cart
    ? {
        qualifyingCount: cart.bundle.qualifyingCount ?? 0,
        discountPct: cart.bundle.discountPct,
        discountCents: cart.bundle.discountCents,
        tierLabel: cart.bundle.tierLabel,
        nextTier: cart.bundle.nextTier,
        memberDiscountCents: cart.member.discountCents,
        memberTier: cart.member.tier,
        peptideCreditsApplied: cart.member.peptideCreditsApplied ?? 0,
        peptideCreditCents: cart.member.creditDiscountCents ?? 0,
        promoDiscountCents: cart.promo?.discountCents ?? 0,
        promoLabel: cart.promo?.labels.join(' + ') || 'Promotion',
        stacksApplied: cart.stacks?.applied ?? [],
        totalDiscountCents: cart.totalDiscount,
        finalTotalCents: cart.total,
      }
    : null
  const codeDiscount = codePreview?.status === 'applied' ? codePreview.amountCents : 0
  const codeFreeShipping = codePreview?.status === 'applied' && codePreview.freeShipping
  const finalTotal = Math.max(0, (cart?.total ?? 0) - codeDiscount)
  // Estimated credit applied before shipping/tax; the server applies it to
  // the full amount (shipping + tax included) when the order is placed.
  const creditEstimate =
    useCredit && creditBalance > 0
      ? Math.min(creditBalance, Math.max(0, finalTotal - pointsToRedeem))
      : 0

  // Sign-in gate
  if (sessionStatus === 'loading') {
    return (
      <div className="max-w-2xl mx-auto px-4 py-24 text-center">
        <Loader2 className="w-10 h-10 text-white/30 mx-auto animate-spin" />
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-24 text-center">
        <ShoppingBag className="w-16 h-16 text-white/10 mx-auto mb-6" />
        <h1 className="text-3xl font-bold mb-3">Your cart is empty</h1>
        <p className="text-white/50 mb-8 max-w-md mx-auto leading-relaxed">
          Browse the catalog and add a few items to get started.
        </p>
        <Link href="/products">
          <Button size="lg">
            <Sparkles className="w-5 h-5" />
            Browse products
          </Button>
        </Link>
      </div>
    )
  }

  async function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (!usingSaved && (!name || !line1 || !city || !state || !zip)) {
      setError('Please fill in all required shipping fields.')
      return
    }
    const appliedCode = codePreview && codePreview.status !== 'invalid' ? codePreview.code : null
    if (codeDraft.trim() && codeDraft.trim().toUpperCase() !== appliedCode) {
      setError(`Tap Apply to use the code ${codeDraft.trim().toUpperCase()}, or clear the discount box.`)
      return
    }
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setError('Please enter a valid email for your order confirmation.')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch('/api/checkout-zelle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            quantity: i.quantity,
          })),
          email,
          ...(usingSaved
            ? { addressId: addressChoice }
            : {
                shippingAddress: {
                  name,
                  line1,
                  line2: line2 || undefined,
                  city,
                  state,
                  zip,
                  country: 'US',
                },
                ...(session?.user ? { saveAddress } : {}),
              }),
          discountCode: appliedCode || undefined,
          loyaltyPointsToRedeem: pointsToRedeem > 0 ? pointsToRedeem : undefined,
          useStoreCredit: creditBalance > 0 ? useCredit : false,
        }),
      })

      const result = await res.json()
      if (!res.ok) {
        throw new Error(result.error || 'Could not place order')
      }

      clearCart()
      clearAppliedCode(null)
      router.push(`/checkout/confirmation?orderId=${result.orderId}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not place order')
      setSubmitting(false)
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-12">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Checkout</h1>
        <p className="text-white/50 mt-1 text-sm">
          Pay via Zelle — your order is reserved as soon as you place it.
        </p>
      </div>

      <UsOnlyNotice />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form column */}
        <form
          onSubmit={handlePlaceOrder}
          className="lg:col-span-2 space-y-6"
        >
          {/* Contact */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-semibold">Contact</h2>
            <Field
              label="Email *"
              value={email}
              onChange={setEmail}
              placeholder="you@email.com"
              required
            />
            {!session?.user && (
              <p className="text-xs text-white/40">
                Your order confirmation and Zelle instructions are sent here — no
                account needed to check out.
              </p>
            )}
          </div>

          {/* Shipping */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-semibold">Shipping address</h2>

            {savedAddresses.length > 0 && (
              <fieldset className="space-y-2" data-testid="saved-addresses">
                <legend className="text-xs uppercase tracking-wider text-white/50 mb-2">Ship to</legend>
                {savedAddresses.map((a) => (
                  <label
                    key={a.id}
                    className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                      addressChoice === a.id ? 'border-brand/60 bg-brand/5' : 'border-white/10 hover:border-white/20'
                    }`}
                  >
                    <input
                      type="radio"
                      name="shipTo"
                      value={a.id}
                      checked={addressChoice === a.id}
                      onChange={() => setAddressChoice(a.id)}
                      className="mt-1 accent-brand"
                    />
                    <MapPin className="w-4 h-4 text-white/40 mt-0.5 shrink-0" aria-hidden />
                    <span className="text-sm leading-relaxed">
                      <span className="font-medium text-white">{a.name}</span>
                      {a.isDefault && (
                        <span className="ml-2 text-[10px] uppercase tracking-wider text-brand-300 border border-brand/40 rounded px-1.5 py-0.5">Default</span>
                      )}
                      <br />
                      <span className="text-white/60">
                        {a.line1}
                        {a.line2 ? `, ${a.line2}` : ''}, {a.city}, {a.state} {a.zip}
                      </span>
                    </span>
                  </label>
                ))}
                <label
                  className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
                    addressChoice === 'new' ? 'border-brand/60 bg-brand/5' : 'border-white/10 hover:border-white/20'
                  }`}
                >
                  <input
                    type="radio"
                    name="shipTo"
                    value="new"
                    checked={addressChoice === 'new'}
                    onChange={() => setAddressChoice('new')}
                    className="accent-brand"
                  />
                  <Plus className="w-4 h-4 text-white/40" aria-hidden />
                  <span className="text-sm text-white/80">Use a new address</span>
                </label>
                <p className="text-xs text-white/40">
                  Manage these in <Link href="/account/addresses" className="text-brand-400 hover:underline">your address book</Link>.
                </p>
              </fieldset>
            )}

            {!usingSaved && (
            <div className="grid grid-cols-1 gap-4">
              <Field
                label="Full name *"
                value={name}
                onChange={setName}
                placeholder="Jane Doe"
                required
              />
              <Field
                label="Address line 1 *"
                value={line1}
                onChange={setLine1}
                placeholder="123 Main Street"
                required
              />
              <Field
                label="Address line 2"
                value={line2}
                onChange={setLine2}
                placeholder="Apt, suite, unit (optional)"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="City *" value={city} onChange={setCity} required />
                <div>
                  <label htmlFor="checkout-state" className="text-xs uppercase tracking-wider text-white/50 block mb-1.5">
                    State *
                  </label>
                  <select
                    id="checkout-state"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 bg-dark-900 border border-white/10 rounded-lg text-white text-sm focus:border-brand focus:outline-none"
                  >
                    <option value="">Select…</option>
                    {US_STATES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <Field label="ZIP *" value={zip} onChange={setZip} required />
              </div>
              {session?.user && (
                <label className="flex items-center gap-3 text-sm text-white/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveAddress}
                    onChange={(e) => setSaveAddress(e.target.checked)}
                    className="h-4 w-4 accent-brand"
                  />
                  Save this address to my account for next time
                </label>
              )}
            </div>
            )}
          </div>

          {/* Discount */}
          <div className="glass rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-semibold">Discount code</h2>
            <DiscountCodeField
              items={items.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity }))}
              onPreview={setCodePreview}
              onDraftChange={setCodeDraft}
            />
          </div>

          {/* Loyalty points redemption — only visible if customer has any. */}
          {loyaltyBalance > 0 && (
            <div className="glass rounded-2xl p-6 space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold">Loyalty points</h2>
                <span className="text-sm text-white/50">
                  Balance: <span className="text-white">{loyaltyBalance.toLocaleString()} pts</span>{' '}
                  <span className="text-white/30">(${(loyaltyBalance / 100).toFixed(2)})</span>
                </span>
              </div>
              {(() => {
                // Cap redemption to whichever is smaller: balance, or the
                // amount that would zero out the cart subtotal (don't let
                // shipping/tax go negative).
                const remainingForRedemption = Math.max(
                  0,
                  (discount?.finalTotalCents ?? subtotal) - 0, // points can't reduce shipping/tax below 0; server clamps
                )
                // Admin redemption cap (% of the goods; 0 = none) — the server applies the same rule.
                const capped = redeemCapPct > 0 ? Math.floor((remainingForRedemption * redeemCapPct) / 100) : remainingForRedemption
                const maxPoints = Math.min(loyaltyBalance, capped)
                const clamped = Math.max(0, Math.min(pointsToRedeem, maxPoints))
                return (
                  <>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={maxPoints}
                        step={Math.max(1, Math.floor(maxPoints / 100))}
                        value={clamped}
                        onChange={(e) => setPointsToRedeem(parseInt(e.target.value) || 0)}
                        className="flex-1 accent-brand"
                      />
                      <input
                        type="number"
                        min={0}
                        max={maxPoints}
                        value={clamped}
                        onChange={(e) =>
                          setPointsToRedeem(
                            Math.max(0, Math.min(maxPoints, parseInt(e.target.value) || 0)),
                          )
                        }
                        className="w-24 px-3 py-2 rounded-lg bg-dark-700 border border-white/10 text-sm text-white text-right focus:outline-none focus:border-brand-400"
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setPointsToRedeem(0)}
                          className="px-2 py-1 rounded-md text-white/50 hover:text-white hover:bg-white/5"
                        >
                          None
                        </button>
                        <button
                          type="button"
                          onClick={() => setPointsToRedeem(maxPoints)}
                          className="px-2 py-1 rounded-md text-brand-300 hover:text-brand-200 hover:bg-brand-500/10"
                        >
                          Use max
                        </button>
                      </div>
                      <p className="text-white/40">
                        {clamped > 0 ? (
                          <>
                            <span className="text-emerald-400 font-medium">
                              -${(clamped / 100).toFixed(2)}
                            </span>{' '}
                            applied (100 pts = $1)
                          </>
                        ) : (
                          '100 pts = $1 off'
                        )}
                        {redeemCapPct > 0 && ` · up to ${redeemCapPct}% of your items`}
                      </p>
                    </div>
                  </>
                )
              })()}
            </div>
          )}

          {/* Store credit — only visible when the customer has some. */}
          {creditBalance > 0 && (
            <div className="glass rounded-2xl p-6 space-y-3" data-testid="store-credit-card">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold">Store credit</h2>
                <span className="text-sm text-white/50">
                  Balance: <span className="text-white">{formatPrice(creditBalance)}</span>
                </span>
              </div>
              <label className="flex items-start gap-3 text-sm text-white/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useCredit}
                  onChange={(e) => setUseCredit(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-500"
                />
                <span>
                  Apply my store credit to this order. It comes off the amount you send by
                  Zelle — shipping and tax included — and returns to your balance if the order
                  is cancelled.
                </span>
              </label>
            </div>
          )}

          {/* Payment notice */}
          <div className="glass rounded-2xl p-6 space-y-3">
            <h2 className="text-lg font-semibold">Payment</h2>
            <div className="rounded-xl border border-brand/40 bg-brand/5 p-4">
              <p className="text-sm font-medium text-white">
                Payment via Zelle
              </p>
              <p className="text-xs text-white/60 mt-1.5 leading-relaxed">
                After you place this order, we'll email you the Zelle send-to
                address and your order number to use as the memo. Your items
                ship as soon as funds arrive (usually same day).
              </p>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-4 text-sm text-red-200">
              {error}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            disabled={submitting}
            className="w-full"
          >
            {submitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Placing order…
              </>
            ) : (
              <>
                <Lock className="w-5 h-5" />
                Place Zelle order — {formatPrice(Math.max(0, finalTotal - creditEstimate))}+
              </>
            )}
          </Button>

          <p className="text-xs text-white/40 text-center">
            Final total includes shipping + tax, calculated on the next screen.
          </p>
        </form>

        {/* Summary column */}
        <aside className="space-y-4">
          <div className="glass rounded-2xl p-6 space-y-4 lg:sticky lg:top-28">
            <h2 className="text-lg font-semibold">Order summary</h2>

            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {!cart ? (
                <div className="flex items-center justify-center py-6 text-white/40 text-sm">
                  <Loader2 className="w-4 h-4 animate-spin mr-2" /> Pricing your cart…
                </div>
              ) : (
                cart.lines.map((line) => (
                  <div key={`${line.productId}|${line.variantId}`} className="flex items-start gap-3 text-sm">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{line.name}</p>
                      <p className="text-white/40 text-xs">
                        Qty {line.quantity} · {formatPrice(line.unitPrice)} ea
                      </p>
                    </div>
                    <p className="font-medium tabular-nums">
                      {formatPrice(line.lineTotal)}
                    </p>
                  </div>
                ))
              )}
            </div>

            <div className="h-px bg-white/10" />

            <div className="space-y-2 text-sm">
              <Row label="Subtotal" value={formatPrice(subtotal)} />

              {/* Auto-applied bundle discount */}
              {discount?.discountCents ? (
                <Row
                  label={
                    <span className="text-emerald-300/90">
                      {discount.tierLabel ?? `Bundle ${discount.discountPct}% off`}
                    </span>
                  }
                  value={
                    <span className="text-emerald-300/90 tabular-nums">
                      −{formatPrice(discount.discountCents)}
                    </span>
                  }
                />
              ) : null}

              {/* Stack / bundle set prices */}
              {discount?.stacksApplied.map((st) =>
                st.discountCents > 0 ? (
                  <Row
                    key={st.slug}
                    label={<span className="text-emerald-300/90" data-testid="summary-stack-line">{st.name}{st.sets > 1 ? ` × ${st.sets}` : ''}</span>}
                    value={<span className="text-emerald-300/90 tabular-nums">−{formatPrice(st.discountCents)}</span>}
                  />
                ) : null,
              )}

              {/* Auto-applied member permanent discount */}
              {discount?.memberDiscountCents ? (
                <Row
                  label={
                    <span className="text-fuchsia-300/90">
                      {discount.memberTier} member discount
                    </span>
                  }
                  value={
                    <span className="text-fuchsia-300/90 tabular-nums">
                      −{formatPrice(discount.memberDiscountCents)}
                    </span>
                  }
                />
              ) : null}

              {/* This cycle's free peptide(s) — the same line the cart shows */}
              {discount?.peptideCreditCents ? (
                <Row
                  label={
                    <span className="text-emerald-300/90" data-testid="summary-peptide-credit">
                      Free peptide{discount.peptideCreditsApplied === 1 ? '' : 's'} · member credit
                    </span>
                  }
                  value={<span className="text-emerald-300/90 tabular-nums">−{formatPrice(discount.peptideCreditCents)}</span>}
                />
              ) : null}

              {discount?.promoDiscountCents ? (
                <Row
                  label={<span className="text-amber-200/90">{discount.promoLabel}</span>}
                  value={<span className="text-amber-200/90 tabular-nums">−{formatPrice(discount.promoDiscountCents)}</span>}
                />
              ) : null}

              {/* Encouragement to hit the next tier */}
              {discount?.nextTier && discount.nextTier.remaining > 0 ? (
                <p className="text-xs text-white/45 pt-1">
                  Add {discount.nextTier.remaining} more
                  {discount.nextTier.remaining === 1 ? " peptide" : " peptides"} for {discount.nextTier.pct}% off.
                </p>
              ) : null}

              {/* Applied discount code — same figure the order is charged */}
              {codePreview?.status === 'applied' && (codeDiscount > 0 || codeFreeShipping) ? (
                <Row
                  label={<span className="text-sky-300/90">Code {codePreview.code}</span>}
                  value={
                    <span className="text-sky-300/90 tabular-nums" data-testid="summary-discount-code">
                      {codeFreeShipping && codeDiscount === 0 ? 'Free shipping' : `−${formatPrice(codeDiscount)}`}
                    </span>
                  }
                />
              ) : null}

              {/* Loyalty points applied */}
              {pointsToRedeem > 0 && (
                <Row
                  label={
                    <span className="text-amber-300/90">
                      Loyalty points ({pointsToRedeem.toLocaleString()})
                    </span>
                  }
                  value={
                    <span className="text-amber-300/90 tabular-nums">
                      −{formatPrice(pointsToRedeem)}
                    </span>
                  }
                />
              )}

              {/* Store credit applied */}
              {creditEstimate > 0 && (
                <Row
                  label={<span className="text-emerald-300">Store credit</span>}
                  value={
                    <span className="text-emerald-300 tabular-nums" data-testid="summary-store-credit">
                      −{formatPrice(creditEstimate)}
                    </span>
                  }
                />
              )}

              <Row label="Shipping" value={codeFreeShipping ? 'Free' : 'Calculated next'} muted />
              <Row label="Tax" value="Calculated next" muted />
            </div>

            <div className="h-px bg-white/10" />

            <Row
              label={<span className="font-semibold">Estimated total</span>}
              value={
                <span className="font-semibold tabular-nums">
                  {formatPrice(Math.max(0, finalTotal - pointsToRedeem - creditEstimate))}+
                </span>
              }
            />
          </div>

          <NoRefundsNotice />
        </aside>
      </div>
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  required,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  required?: boolean
}) {
  const id = `checkout-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`
  return (
    <div>
      <label htmlFor={id} className="text-xs uppercase tracking-wider text-white/50 block mb-1.5">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        className="w-full px-3 py-2.5 bg-dark-900 border border-white/10 rounded-lg text-white placeholder:text-white/30 text-sm focus:border-brand focus:outline-none"
      />
    </div>
  )
}

function Row({
  label,
  value,
  muted,
}: {
  label: React.ReactNode
  value: React.ReactNode
  muted?: boolean
}) {
  return (
    <div className="flex items-center justify-between">
      <span className={muted ? 'text-white/40' : 'text-white/60'}>{label}</span>
      <span className={muted ? 'text-white/40' : ''}>{value}</span>
    </div>
  )
}
