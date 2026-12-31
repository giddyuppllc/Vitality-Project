'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CalendarClock, Gift, Layers, PenLine, Plus, Save, Trash2, Users, X } from 'lucide-react'
import { ContentBlocksList } from '@/components/admin/content-block-editor'
import { CONTENT_BLOCKS, type ContentValues } from '@/lib/site-content-defs'
import { DEFAULT_TIER_PERKS, PAID_TIERS, TIER_LABEL_MAX, TIER_PERKS_MAX, TIER_TAGLINE_MAX, type PaidTier, type TIER_BENEFITS, type TierBenefit, type TierBenefitsMap } from '@/lib/membership-tiers'
import { isoToLocalInput, localInputToIso } from '@/lib/datetime-local'

type Tab = 'tiers' | 'promos' | 'bulk' | 'copy'
type Kind = 'PERCENT_OFF' | 'FIXED_PRICE' | 'BONUS_POINTS' | 'GRANT' | 'FREE_SHIPPING'
type Audience = 'EVERYONE' | 'MEMBERS' | 'TIERS'

export interface PromoRow {
  id: string
  name: string
  kind: Kind
  audience: Audience
  tiers: string[]
  percentOff: number | null
  pointsMultiplierPct: number | null
  grantPoints: number | null
  grantCreditCents: number | null
  grantPeptideCredits: number | null
  startsAt: string
  endsAt: string
  active: boolean
  priority: number
  stackable: boolean
  bannerText: string | null
  grantedAt: string | null
  createdAt: string
  items: Array<{ productId: string; variantId: string | null; priceCents: number }>
}
export interface ProductOption {
  id: string
  name: string
  price: number
  memberPrice: number | null
  variants: Array<{ id: string; name: string; price: number; memberPrice: number | null }>
}

const KIND_LABEL: Record<Kind, string> = {
  PERCENT_OFF: 'Extra % off',
  FIXED_PRICE: 'Fixed price on products',
  BONUS_POINTS: 'Bonus points',
  GRANT: 'One-time grant',
  FREE_SHIPPING: 'Free shipping',
}
const AUDIENCE_LABEL: Record<Audience, string> = { EVERYONE: 'Everyone (incl. guests)', MEMBERS: 'All members', TIERS: 'Chosen tiers' }

const money = (c: number | null | undefined) => (c == null ? '—' : `$${(c / 100).toFixed(2)}`)
const dollarsIn = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2))
const centsOf = (s: string) => {
  const n = Number(s.trim().replace(/[$,]/g, ''))
  return s.trim() === '' || !Number.isFinite(n) ? NaN : Math.round(n * 100)
}
const intOf = (s: string) => (s.trim() === '' ? 0 : Number.isInteger(Number(s)) ? Number(s) : NaN)
const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, '')

const card = 'glass rounded-2xl p-5'
const inputCls = 'w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm focus:outline-none focus:border-brand-400'
const btn = 'min-h-[40px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40'
const btnPrimary = `${btn} bg-brand-500 hover:bg-brand-400 text-white`
const btnQuiet = `${btn} bg-white/[0.06] hover:bg-white/10 text-white/80`

function Msg({ m }: { m: { kind: 'ok' | 'err'; text: string } | null }) {
  if (!m) return null
  return (
    <div role={m.kind === 'err' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${m.kind === 'err' ? 'bg-red-500/10 text-red-300 border border-red-500/30' : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'}`}>
      {m.text}
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-white/60 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-white/35 mt-1">{hint}</span>}
    </label>
  )
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex items-center justify-between gap-3 w-full min-h-[40px] text-sm text-left">
      <span className="text-white/75">{label}</span>
      <span className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${checked ? 'bg-brand-500' : 'bg-white/15'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

export function MembershipManager(props: {
  initialTiers: TierBenefitsMap
  defaults: typeof TIER_BENEFITS
  members: Record<PaidTier, number>
  initialPromotions: PromoRow[]
  products: ProductOption[]
  /** The membership page's copy blocks (Page copy tab). */
  pageCopy?: Array<{ id: string; values: ContentValues; edited: string[] }>
  initialTab: Tab
}) {
  const [tab, setTab] = useState<Tab>(props.initialTab)
  const [tiers, setTiers] = useState(props.initialTiers)
  const tabs: Array<{ id: Tab; label: string; icon: typeof Layers }> = [
    { id: 'tiers', label: 'Tiers', icon: Layers },
    { id: 'promos', label: 'Promotions', icon: Gift },
    { id: 'bulk', label: 'Bulk adjust', icon: Users },
    { id: 'copy', label: 'Page copy', icon: PenLine },
  ]
  const go = (t: Tab) => {
    setTab(t)
    const u = new URL(window.location.href)
    u.searchParams.set('tab', t === 'promos' ? 'promos' : t)
    window.history.replaceState(null, '', u)
  }
  return (
    <div className="space-y-5 pb-16">
      <div className="flex gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/10 w-full sm:w-fit overflow-x-auto" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 min-h-[40px] rounded-lg text-sm whitespace-nowrap ${tab === t.id ? 'bg-brand-500 text-white' : 'text-white/60 hover:text-white'}`}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>
      {tab === 'tiers' && <TiersTab tiers={tiers} setTiers={setTiers} defaults={props.defaults} members={props.members} />}
      {tab === 'promos' && <PromosTab initial={props.initialPromotions} products={props.products} tiers={tiers} members={props.members} />}
      {tab === 'bulk' && <BulkTab tiers={tiers} members={props.members} />}
      {tab === 'copy' && (
        <div className="space-y-4">
          <p className="text-sm text-white/45 max-w-3xl">
            The membership page&apos;s words and photo, the ribbon and badge on the plan cards, and the join box. The plan names,
            prices, taglines and perks come from the Tiers tab. The terms &amp; rules at the bottom of the page stay fixed.
          </p>
          <ContentBlocksList
            blocks={CONTENT_BLOCKS.filter((b) => b.id.startsWith('membership.'))}
            data={props.pageCopy ?? []}
            optionLabels={{ CLUB: tiers.CLUB.label, PLUS: tiers.PLUS.label, PREMIUM: tiers.PREMIUM.label }}
          />
        </div>
      )}
    </div>
  )
}

/* ───────────────────────── Tiers ───────────────────────── */

interface TierDraft {
  label: string
  tagline: string
  monthlyPrice: string
  discountPct: string
  monthlyCredit: string
  peptideCredits: string
  pointsMultiplierPct: string
  freeShipping: boolean
  freeBacAndSyringes: boolean
  supplyPerks: string
  perks: string
  active: boolean
}
const draftOf = (t: TierBenefit): TierDraft => ({
  label: t.label,
  tagline: t.tagline,
  monthlyPrice: dollarsIn(t.monthlyPriceCents),
  discountPct: String(t.permanentDiscountPct),
  monthlyCredit: dollarsIn(t.monthlyCreditCents),
  peptideCredits: String(t.freePeptideCreditsPerPeriod),
  pointsMultiplierPct: String(t.pointsMultiplierPct),
  freeShipping: t.freeShipping,
  freeBacAndSyringes: t.freeBacAndSyringes,
  supplyPerks: t.supplyPerks ?? '',
  perks: (t.perks ?? []).join('\n'),
  active: t.active,
})

function TiersTab({ tiers, setTiers, defaults, members }: { tiers: TierBenefitsMap; setTiers: (t: TierBenefitsMap) => void; defaults: typeof TIER_BENEFITS; members: Record<PaidTier, number> }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-white/45 max-w-3xl">
        These start from the built-in plan and are what checkout charges, what the membership page promises and what new
        signups are invoiced. Members already paying keep their locked monthly rate unless you choose to move them to a new
        price, which is then billed from each member&apos;s next renewal. Closing a tier hides it from the membership page;
        its members keep their benefits.
      </p>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {PAID_TIERS.map((t) => (
          <TierCard key={t} tier={t} live={tiers[t]} def={defaults[t]} members={members[t]} onSaved={setTiers} />
        ))}
      </div>
    </div>
  )
}

function TierCard({ tier, live, def, members, onSaved }: { tier: PaidTier; live: TierBenefit; def: (typeof TIER_BENEFITS)[PaidTier]; members: number; onSaved: (t: TierBenefitsMap) => void }) {
  const [d, setD] = useState<TierDraft>(draftOf(live))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const set = <K extends keyof TierDraft>(k: K, v: TierDraft[K]) => setD((x) => ({ ...x, [k]: v }))
  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(live))
  const newPrice = centsOf(d.monthlyPrice)
  const priceChanged = Number.isFinite(newPrice) && newPrice !== live.monthlyPriceCents
  const [applyExisting, setApplyExisting] = useState(false)
  const [reach, setReach] = useState<{ all: number; differ: number } | null>(null)
  useEffect(() => {
    if (!priceChanged || newPrice < 100) return setReach(null)
    let stop = false
    const t = setTimeout(() => {
      fetch('/api/admin/membership/tiers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tier, monthlyPriceCents: newPrice }) })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => !stop && setReach(j))
        .catch(() => {})
    }, 300)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [priceChanged, newPrice, tier])

  const save = async () => {
    const label = d.label.trim()
    if (label.length < 1 || label.length > TIER_LABEL_MAX) return setMsg({ kind: 'err', text: `The tier name must be 1–${TIER_LABEL_MAX} characters.` })
    const body = {
      tier,
      label,
      tagline: d.tagline.trim() || null,
      monthlyPriceCents: centsOf(d.monthlyPrice),
      permanentDiscountPct: intOf(d.discountPct),
      freePeptideCreditsPerPeriod: intOf(d.peptideCredits),
      monthlyCreditCents: centsOf(d.monthlyCredit || '0'),
      pointsMultiplierPct: intOf(d.pointsMultiplierPct),
      freeShipping: d.freeShipping,
      freeBacAndSyringes: d.freeBacAndSyringes,
      supplyPerks: d.supplyPerks.trim() || null,
      perks: d.perks.split('\n').map((l) => l.trim()).filter(Boolean),
      applyPriceToExisting: priceChanged && applyExisting,
      active: d.active,
    }
    if (body.perks.length > TIER_PERKS_MAX) return setMsg({ kind: 'err', text: `At most ${TIER_PERKS_MAX} perks per tier.` })
    if (body.applyPriceToExisting && !confirm(`Move ${reach?.differ ?? 'the'} current ${live.label} member(s) to ${money(newPrice)}/mo? It is billed from each member's next renewal invoice; nothing already invoiced changes. They see a notice on their account.`)) return
    if (Object.values(body).some((v) => typeof v === 'number' && Number.isNaN(v))) return setMsg({ kind: 'err', text: 'Check the numbers — whole numbers for %, credits and multiplier; dollars for prices.' })
    setBusy(true)
    const res = await fetch('/api/admin/membership/tiers', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setMsg({ kind: 'err', text: j.error ?? 'Save failed' })
    onSaved(j.tiers)
    setD(draftOf(j.tier))
    setApplyExisting(false)
    setMsg({
      kind: 'ok',
      text: j.existing
        ? `Saved — live now. ${j.existing.moved} current member(s) move to the new price at their next renewal.`
        : priceChanged
          ? 'Saved — live now. New signups pay the new price; current members keep their rate.'
          : 'Saved — live now.',
    })
  }
  const resetDefaults = () =>
    setD((x) => ({
      ...x,
      monthlyPrice: dollarsIn(def.monthlyPriceCents),
      discountPct: String(def.permanentDiscountPct),
      peptideCredits: String(def.freePeptideCreditsPerPeriod),
      freeShipping: def.freeShipping,
      freeBacAndSyringes: def.freeBacAndSyringes,
      perks: DEFAULT_TIER_PERKS[tier].join('\n'),
    }))

  return (
    <div className={`${card} space-y-4 ${!d.active ? 'opacity-80' : ''}`} data-testid={`tier-card-${tier}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">{live.label}</h2>
          <p className="text-xs text-white/45">{members} active member{members === 1 ? '' : 's'}</p>
        </div>
        <span className={`text-[11px] px-2 py-1 rounded-full ${d.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-white/50'}`}>{d.active ? 'Open to signups' : 'Closed'}</span>
      </div>
      <div className="grid grid-cols-1 gap-3">
        <Field label="Name customers see" hint={`default “${def.label}” · used on the store, the Clubhouse and in emails`}>
          <input className={inputCls} value={d.label} onChange={(e) => set('label', e.target.value)} maxLength={TIER_LABEL_MAX} aria-label={`${live.label} display name`} data-testid={`tier-label-${tier}`} />
        </Field>
        <Field label="Tagline" hint={`default “${def.tagline}”`}>
          <input className={inputCls} value={d.tagline} onChange={(e) => set('tagline', e.target.value)} maxLength={TIER_TAGLINE_MAX} aria-label={`${live.label} tagline`} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Monthly price ($)" hint={`default ${money(def.monthlyPriceCents)}`}>
          <input className={inputCls} inputMode="decimal" value={d.monthlyPrice} onChange={(e) => set('monthlyPrice', e.target.value)} aria-label={`${live.label} monthly price`} />
        </Field>
        <Field label="Member discount (%)" hint={`default ${def.permanentDiscountPct}%`}>
          <input className={inputCls} inputMode="numeric" value={d.discountPct} onChange={(e) => set('discountPct', e.target.value)} aria-label={`${live.label} member discount`} />
        </Field>
        <Field label="Monthly store credit ($)" hint="the .vip reward on the 1st">
          <input className={inputCls} inputMode="decimal" value={d.monthlyCredit} onChange={(e) => set('monthlyCredit', e.target.value)} aria-label={`${live.label} monthly store credit`} />
        </Field>
        <Field label="Free peptides / month" hint={`default ${def.freePeptideCreditsPerPeriod}`}>
          <input className={inputCls} inputMode="numeric" value={d.peptideCredits} onChange={(e) => set('peptideCredits', e.target.value)} aria-label={`${live.label} free peptide credits`} />
        </Field>
        <Field label="Points multiplier (%)" hint={`= ${(Number(d.pointsMultiplierPct) / 100 || 0).toString()}× points`}>
          <input className={inputCls} inputMode="numeric" value={d.pointsMultiplierPct} onChange={(e) => set('pointsMultiplierPct', e.target.value)} aria-label={`${live.label} points multiplier`} />
        </Field>
      </div>
      <div className="divide-y divide-white/5 border-y border-white/5">
        <Toggle label="Free shipping" checked={d.freeShipping} onChange={(v) => set('freeShipping', v)} />
        <Toggle label="Free BAC water + syringes" checked={d.freeBacAndSyringes} onChange={(v) => set('freeBacAndSyringes', v)} />
        <Toggle label="Open to new signups" checked={d.active} onChange={(v) => set('active', v)} />
      </div>
      {priceChanged && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/[0.06] p-3 space-y-2 text-sm" data-testid={`tier-price-change-${tier}`}>
          <p className="text-amber-200 font-medium">
            New price {money(newPrice)}/mo (now {money(live.monthlyPriceCents)})
          </p>
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="radio" name={`apply-${tier}`} checked={!applyExisting} onChange={() => setApplyExisting(false)} className="mt-1" />
            <span className="text-white/75">New signups only. Current members keep the rate they joined at.</span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="radio" name={`apply-${tier}`} checked={applyExisting} onChange={() => setApplyExisting(true)} className="mt-1" />
            <span className="text-white/75">
              Also move current members{reach ? ` (${reach.differ} of ${reach.all} pay a different rate)` : ''} to the new price from their next renewal. What they
              have already been invoiced for never changes; they see a notice on their account.
            </span>
          </label>
        </div>
      )}
      <Field label="Perks on the membership page (one per line)" hint="Shown under the discount and free-peptide lines, which follow the numbers above">
        <textarea className={`${inputCls} min-h-[96px]`} value={d.perks} onChange={(e) => set('perks', e.target.value)} aria-label={`${live.label} perks`} data-testid={`tier-perks-${tier}`} />
      </Field>
      <Field label="Supply perks (internal notes)">
        <textarea className={`${inputCls} min-h-[60px]`} value={d.supplyPerks} onChange={(e) => set('supplyPerks', e.target.value)} maxLength={500} aria-label={`${live.label} supply perks`} />
      </Field>
      <Msg m={msg} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={!dirty || busy} onClick={save}><Save className="w-4 h-4" /> {busy ? 'Saving…' : 'Save tier'}</button>
        <button type="button" className={btnQuiet} onClick={resetDefaults}>Use plan defaults</button>
      </div>
    </div>
  )
}

/* ───────────────────────── Promotions ───────────────────────── */

type PromoDraft = {
  id?: string
  name: string
  kind: Kind
  audience: Audience
  tiers: PaidTier[]
  percentOff: string
  pointsMultiplierPct: string
  grantPoints: string
  grantCredit: string
  grantPeptideCredits: string
  startsAt: string
  endsAt: string
  active: boolean
  priority: string
  stackable: boolean
  bannerText: string
  items: Array<{ productId: string; variantId: string | null; price: string }>
}

const blankDraft = (): PromoDraft => {
  const now = new Date()
  const end = new Date(now.getTime() + 7 * 86400e3)
  return {
    name: '', kind: 'PERCENT_OFF', audience: 'MEMBERS', tiers: [], percentOff: '10', pointsMultiplierPct: '200',
    grantPoints: '', grantCredit: '', grantPeptideCredits: '', startsAt: isoToLocalInput(now), endsAt: isoToLocalInput(end),
    active: true, priority: '0', stackable: false, bannerText: '', items: [],
  }
}
const draftFromRow = (p: PromoRow): PromoDraft => ({
  id: p.id, name: p.name, kind: p.kind, audience: p.audience, tiers: p.tiers as PaidTier[],
  percentOff: String(p.percentOff ?? ''), pointsMultiplierPct: String(p.pointsMultiplierPct ?? ''),
  grantPoints: String(p.grantPoints ?? ''), grantCredit: dollarsIn(p.grantCreditCents), grantPeptideCredits: String(p.grantPeptideCredits ?? ''),
  startsAt: isoToLocalInput(p.startsAt), endsAt: isoToLocalInput(p.endsAt), active: p.active, priority: String(p.priority), stackable: p.stackable, bannerText: p.bannerText ?? '',
  items: p.items.map((i) => ({ productId: i.productId, variantId: i.variantId, price: dollarsIn(i.priceCents) })),
})

function promoState(p: PromoRow, now: number): { label: string; cls: string } {
  if (!p.active) return { label: 'Off', cls: 'bg-white/10 text-white/50' }
  if (new Date(p.endsAt).getTime() <= now) return { label: 'Ended', cls: 'bg-white/10 text-white/40' }
  if (new Date(p.startsAt).getTime() > now) return { label: 'Scheduled', cls: 'bg-amber-500/15 text-amber-300' }
  return { label: 'Live', cls: 'bg-emerald-500/15 text-emerald-300' }
}

function PromosTab({ initial, products, tiers, members }: { initial: PromoRow[]; products: ProductOption[]; tiers: TierBenefitsMap; members: Record<PaidTier, number> }) {
  const [list, setList] = useState(initial)
  const [draft, setDraft] = useState<PromoDraft | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [grant, setGrant] = useState<null | { id: string; preview: { count: number; sample: Array<{ name: string | null; email: string; tier: string }> } }>(null)
  const [now] = useState(() => Date.now())
  const productName = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const reload = async () => {
    const r = await fetch('/api/admin/membership/promotions').then((x) => x.json())
    setList(
      (r.promotions as Array<Omit<PromoRow, 'items'> & { items: Array<{ productId: string; variantKey: string; priceCents: number }> }>).map((p) => ({
        ...p,
        items: p.items.map((i) => ({ productId: i.productId, variantId: i.variantKey || null, priceCents: i.priceCents })),
      })),
    )
  }

  const toPayload = (d: PromoDraft) => ({
    name: d.name,
    kind: d.kind,
    audience: d.audience,
    tiers: d.audience === 'TIERS' ? d.tiers : [],
    percentOff: d.kind === 'PERCENT_OFF' ? intOf(d.percentOff) : null,
    pointsMultiplierPct: d.kind === 'BONUS_POINTS' ? intOf(d.pointsMultiplierPct) : null,
    grantPoints: d.kind === 'GRANT' ? intOf(d.grantPoints) || null : null,
    grantCreditCents: d.kind === 'GRANT' && d.grantCredit.trim() ? centsOf(d.grantCredit) : null,
    grantPeptideCredits: d.kind === 'GRANT' ? intOf(d.grantPeptideCredits) || null : null,
    startsAt: localInputToIso(d.startsAt),
    endsAt: localInputToIso(d.endsAt),
    active: d.active,
    priority: intOf(d.priority),
    stackable: d.stackable,
    bannerText: d.audience === 'EVERYONE' && d.kind !== 'GRANT' ? d.bannerText.trim() || null : null,
    items: d.kind === 'FIXED_PRICE' ? d.items.map((i) => ({ productId: i.productId, variantId: i.variantId, priceCents: centsOf(i.price) })) : [],
  })

  const save = async () => {
    if (!draft) return
    const body = toPayload(draft)
    const res = await fetch(draft.id ? `/api/admin/membership/promotions/${draft.id}` : '/api/admin/membership/promotions', {
      method: draft.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return setMsg({ kind: 'err', text: j.error ?? 'Save failed' })
    setDraft(null)
    setMsg({ kind: 'ok', text: draft.id ? 'Promotion updated.' : 'Promotion created.' })
    reload()
  }
  const toggleActive = async (p: PromoRow) => {
    const res = await fetch(`/api/admin/membership/promotions/${p.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(toPayload({ ...draftFromRow(p), active: !p.active })) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return setMsg({ kind: 'err', text: j.error ?? 'Could not change it' })
    reload()
  }
  const remove = async (p: PromoRow) => {
    if (!window.confirm(`Delete “${p.name}”? Grants already made stay on members' accounts.`)) return
    const res = await fetch(`/api/admin/membership/promotions/${p.id}`, { method: 'DELETE' })
    if (!res.ok) return setMsg({ kind: 'err', text: 'Could not delete it' })
    reload()
  }
  const previewGrant = async (p: PromoRow) => {
    const res = await fetch(`/api/admin/membership/promotions/${p.id}/grant`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return setMsg({ kind: 'err', text: j.error ?? 'Could not preview' })
    setGrant({ id: p.id, preview: j })
  }
  const runGrant = async () => {
    if (!grant) return
    const res = await fetch(`/api/admin/membership/promotions/${grant.id}/grant`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: true }) })
    const j = await res.json().catch(() => ({}))
    setGrant(null)
    if (!res.ok) return setMsg({ kind: 'err', text: j.error ?? 'Grant failed' })
    setMsg({ kind: j.failed?.length ? 'err' : 'ok', text: `Granted to ${j.applied} member${j.applied === 1 ? '' : 's'}${j.duplicates ? ` (${j.duplicates} already had it)` : ''}${j.failed?.length ? `; ${j.failed.length} failed: ${j.failed.map((f: { email: string; error: string }) => `${f.email} — ${f.error}`).slice(0, 3).join('; ')}` : ''}.` })
    reload()
  }

  const describe = (p: PromoRow) => {
    switch (p.kind) {
      case 'PERCENT_OFF': return `${p.percentOff}% extra off`
      case 'BONUS_POINTS': return `${(p.pointsMultiplierPct ?? 100) / 100}× purchase points`
      case 'FREE_SHIPPING': return 'Free shipping'
      case 'FIXED_PRICE': return p.items.map((i) => { const pr = productName.get(i.productId); const v = pr?.variants.find((x) => x.id === i.variantId); return `${pr?.name ?? 'removed product'}${v ? ` ${v.name}` : ''} ${money(i.priceCents)}` }).join(', ')
      case 'GRANT': return [p.grantPoints && `${p.grantPoints} points`, p.grantCreditCents && `${money(p.grantCreditCents)} credit`, p.grantPeptideCredits && `${p.grantPeptideCredits} peptide credit${p.grantPeptideCredits === 1 ? '' : 's'}`].filter(Boolean).join(' + ')
    }
  }
  const audienceText = (p: PromoRow) => (p.audience === 'TIERS' ? p.tiers.map((t) => tiers[t as PaidTier]?.label ?? t).join(', ') : AUDIENCE_LABEL[p.audience])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-white/45 max-w-3xl">
          Time-boxed offers. Price tags and checkout use the same rules, so members always pay what they see.
        </p>
        <button type="button" className={btnPrimary} onClick={() => { setDraft(blankDraft()); setMsg(null) }}><Plus className="w-4 h-4" /> New promotion</button>
      </div>
      <Msg m={msg} />
      {draft && <PromoEditor draft={draft} setDraft={setDraft} onSave={save} onCancel={() => setDraft(null)} products={products} tiers={tiers} members={members} />}

      {grant && (
        <div className={`${card} border border-brand-400/30 space-y-3`} data-testid="grant-preview">
          <p className="font-semibold">This grant reaches {grant.preview.count} active member{grant.preview.count === 1 ? '' : 's'}. Each gets it once, ever.</p>
          <ul className="text-sm text-white/60 max-h-48 overflow-auto">
            {grant.preview.sample.map((s) => <li key={s.email}>{s.name ?? s.email} · {tiers[s.tier as PaidTier]?.label ?? s.tier}</li>)}
            {grant.preview.count > grant.preview.sample.length && <li className="text-white/40">…and {grant.preview.count - grant.preview.sample.length} more</li>}
          </ul>
          <div className="flex gap-2">
            <button type="button" className={btnPrimary} onClick={runGrant} disabled={!grant.preview.count}>Grant now</button>
            <button type="button" className={btnQuiet} onClick={() => setGrant(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {list.length === 0 && <div className={`${card} text-sm text-white/45`}>No promotions yet.</div>}
        {list.map((p) => {
          const st = promoState(p, now)
          return (
            <div key={p.id} className={`${card} flex flex-col md:flex-row md:items-center gap-3`} data-testid={`promo-${p.id}`}>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{p.name}</span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/[0.06] text-white/60">{KIND_LABEL[p.kind]}</span>
                </div>
                <p className="text-sm text-white/70 mt-1 break-words">{describe(p)}</p>
                <p className="text-xs text-white/40 mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  <span>{audienceText(p)}</span>
                  <span className="inline-flex items-center gap-1"><CalendarClock className="w-3 h-3" /> {new Date(p.startsAt).toLocaleString()} → {new Date(p.endsAt).toLocaleString()}</span>
                  <span>priority {p.priority} · {p.stackable ? 'stacks' : 'exclusive'}</span>
                  {p.grantedAt && <span>last granted {new Date(p.grantedAt).toLocaleString()}</span>}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.kind === 'GRANT' && st.label === 'Live' && <button type="button" className={btnQuiet} onClick={() => previewGrant(p)}><Gift className="w-4 h-4" /> Grant…</button>}
                <button type="button" className={btnQuiet} onClick={() => toggleActive(p)}>{p.active ? 'Turn off' : 'Turn on'}</button>
                <button type="button" className={btnQuiet} onClick={() => { setDraft(draftFromRow(p)); setMsg(null) }}>Edit</button>
                <button type="button" className={`${btn} bg-red-500/10 text-red-300 hover:bg-red-500/20`} onClick={() => remove(p)} aria-label={`Delete ${p.name}`}><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          )
        })}
      </div>

      <details className={`${card} text-sm text-white/55`}>
        <summary className="cursor-pointer font-medium text-white/75">How promotions combine</summary>
        <ul className="list-disc pl-5 mt-2 space-y-1">
          <li>A promotion is live while it is on and between its start and end.</li>
          <li>Within one type, the highest priority goes first. An <em>exclusive</em> promotion applies only if it is first, and then alone; <em>stacking</em> promotions add up until an exclusive one is reached.</li>
          <li>Extra % offs add up (max 90%). Bonus points add their extra part (2× + 1.5× = 2.5×). Of fixed prices for the same size, the lowest wins. Any live free-shipping promotion ships free.</li>
          <li>Different types always combine: member price first, then a fixed promo price if lower, then the extra % off. Discount codes still apply on top.</li>
          <li>One-time grants are run by you (Grant…), reach every active member in the audience once, and can be re-run to cover new members.</li>
        </ul>
      </details>
    </div>
  )
}

function PromoEditor({ draft, setDraft, onSave, onCancel, products, tiers, members }: {
  draft: PromoDraft
  setDraft: (d: PromoDraft | null) => void
  onSave: () => void
  onCancel: () => void
  products: ProductOption[]
  tiers: TierBenefitsMap
  members: Record<PaidTier, number>
}) {
  const set = <K extends keyof PromoDraft>(k: K, v: PromoDraft[K]) => setDraft({ ...draft, [k]: v })
  const [pick, setPick] = useState({ productId: '', variantId: '' })
  const reachTiers: readonly PaidTier[] = draft.audience === 'TIERS' ? draft.tiers : PAID_TIERS
  const pageReach = reachTiers.reduce((s, t) => s + members[t], 0)
  // Live count from the server (POST /api/admin/membership/promotions/reach),
  // refreshed whenever the audience changes, so the owner sees exactly who a
  // promotion will reach before saving. The page-load count is the fallback.
  const [live, setLive] = useState<{ key: string; members: number } | null>(null)
  const reachKey = `${draft.audience}:${[...draft.tiers].sort().join(',')}`
  useEffect(() => {
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/membership/promotions/reach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audience: draft.audience, tiers: draft.tiers }),
        })
        if (!res.ok) return
        const body = (await res.json()) as { members?: unknown }
        if (!cancelled && typeof body.members === 'number') setLive({ key: reachKey, members: body.members })
      } catch {
        /* keep the page-load count */
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [reachKey, draft.audience, draft.tiers])
  const liveCurrent = live && live.key === reachKey ? live.members : null
  const reachMembers = liveCurrent ?? pageReach
  const chosen = products.find((p) => p.id === pick.productId)

  const addItem = () => {
    if (!chosen) return
    const variantId = pick.variantId || null
    const unit = variantId ? chosen.variants.find((v) => v.id === variantId) : chosen.variants[0] ?? chosen
    if (draft.items.some((i) => i.productId === chosen.id && i.variantId === variantId)) return
    set('items', [...draft.items, { productId: chosen.id, variantId, price: dollarsIn(unit?.memberPrice ?? unit?.price ?? null) }])
    setPick({ productId: '', variantId: '' })
  }
  useEffect(() => { setPick((p) => ({ ...p, variantId: '' })) }, [pick.productId])

  return (
    <div className={`${card} border border-brand-400/30 space-y-4`} data-testid="promo-editor">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{draft.id ? 'Edit promotion' : 'New promotion'}</h2>
        <button type="button" onClick={onCancel} aria-label="Close" className="p-2 text-white/50 hover:text-white"><X className="w-4 h-4" /></button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Field label="Name (members see it in the cart)">
          <input className={inputCls} value={draft.name} onChange={(e) => set('name', e.target.value)} maxLength={120} placeholder="e.g. Spring members week" />
        </Field>
        <Field label="Type">
          <select className={inputCls} value={draft.kind} onChange={(e) => set('kind', e.target.value as Kind)}>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </Field>
        <Field label="Who">
          <select className={inputCls} value={draft.audience} onChange={(e) => set('audience', e.target.value as Audience)}>
            {(Object.keys(AUDIENCE_LABEL) as Audience[]).map((a) => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}
          </select>
        </Field>
      </div>
      {draft.audience === 'TIERS' && (
        <div className="flex flex-wrap gap-2">
          {PAID_TIERS.map((t) => {
            const on = draft.tiers.includes(t)
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => set('tiers', on ? draft.tiers.filter((x) => x !== t) : [...draft.tiers, t])}
                className={`px-3 min-h-[36px] rounded-lg text-sm border ${on ? 'bg-brand-500/20 border-brand-400 text-white' : 'border-white/10 text-white/60'}`}>
                {tiers[t].label} <span className="text-white/40">({members[t]})</span>
              </button>
            )
          })}
        </div>
      )}
      <p className="text-xs text-white/50 inline-flex items-center gap-1.5" data-testid="promo-reach">
        <Users className="w-3.5 h-3.5" />
        Will reach {draft.audience === 'EVERYONE' ? 'every shopper, including guests, and ' : ''}
        <strong className="text-white tabular-nums" data-testid="promo-reach-count">{reachMembers}</strong> active member{reachMembers === 1 ? '' : 's'}
        {draft.kind === 'GRANT' && draft.audience === 'EVERYONE' ? ' (grants go to members only)' : ''}
        <span className="text-white/30">{liveCurrent === null ? '· checking…' : '· live count'}</span>
      </p>
      {draft.audience === 'TIERS' && draft.tiers.length === 0 && (
        <p className="text-xs text-amber-300 inline-flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Pick at least one tier — as it stands this reaches no one.</p>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {draft.kind === 'PERCENT_OFF' && (
          <Field label="Extra % off" hint="on top of member pricing">
            <input className={inputCls} inputMode="numeric" value={draft.percentOff} onChange={(e) => set('percentOff', e.target.value)} />
          </Field>
        )}
        {draft.kind === 'BONUS_POINTS' && (
          <Field label="Points multiplier (%)" hint="200 = double points">
            <input className={inputCls} inputMode="numeric" value={draft.pointsMultiplierPct} onChange={(e) => set('pointsMultiplierPct', e.target.value)} />
          </Field>
        )}
        {draft.kind === 'GRANT' && (
          <>
            <Field label="Points"><input className={inputCls} inputMode="numeric" value={draft.grantPoints} onChange={(e) => set('grantPoints', e.target.value)} /></Field>
            <Field label="Store credit ($)"><input className={inputCls} inputMode="decimal" value={draft.grantCredit} onChange={(e) => set('grantCredit', e.target.value)} /></Field>
            <Field label="Peptide credits"><input className={inputCls} inputMode="numeric" value={draft.grantPeptideCredits} onChange={(e) => set('grantPeptideCredits', e.target.value)} /></Field>
          </>
        )}
        <Field label="Starts"><input type="datetime-local" className={inputCls} value={draft.startsAt} onChange={(e) => set('startsAt', e.target.value)} /></Field>
        <Field label="Ends"><input type="datetime-local" className={inputCls} value={draft.endsAt} onChange={(e) => set('endsAt', e.target.value)} /></Field>
        <Field label="Priority" hint="higher goes first">
          <input className={inputCls} inputMode="numeric" value={draft.priority} onChange={(e) => set('priority', e.target.value)} />
        </Field>
      </div>
      {draft.audience === 'EVERYONE' && draft.kind !== 'GRANT' && (
        <Field label="Store banner (optional)" hint="Shown at the top of every store page while the promotion is live. Empty = no banner.">
          <input className={inputCls} value={draft.bannerText} maxLength={140} onChange={(e) => set('bannerText', e.target.value)} aria-label="Store banner text" data-testid="promo-banner-text" />
        </Field>
      )}

      {draft.kind === 'FIXED_PRICE' && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-white/60">Products and prices</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <select className={inputCls} value={pick.productId} onChange={(e) => setPick({ ...pick, productId: e.target.value })} aria-label="Product">
              <option value="">Choose a product…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {chosen && chosen.variants.length > 0 && (
              <select className={inputCls} value={pick.variantId} onChange={(e) => setPick({ ...pick, variantId: e.target.value })} aria-label="Size">
                <option value="">Every size</option>
                {chosen.variants.map((v) => <option key={v.id} value={v.id}>{v.name} — {money(v.price)}</option>)}
              </select>
            )}
            <button type="button" className={btnQuiet} onClick={addItem} disabled={!chosen}><Plus className="w-4 h-4" /> Add</button>
          </div>
          <ul className="divide-y divide-white/5">
            {draft.items.map((it, i) => {
              const p = products.find((x) => x.id === it.productId)
              const v = p?.variants.find((x) => x.id === it.variantId)
              const list = v?.price ?? (it.variantId ? null : p?.variants.length ? null : p?.price ?? null)
              const c = centsOf(it.price)
              const above = list != null && c >= list
              return (
                <li key={`${it.productId}:${it.variantId}`} className="py-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="flex-1 min-w-[10rem]">{p?.name ?? 'Removed product'} <span className="text-white/45">{v ? v.name : it.variantId ? '' : p?.variants.length ? 'every size' : ''}</span>{list != null && <span className="text-white/35"> · store {money(list)}</span>}</span>
                  <span className="relative">
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-white/35 text-xs">$</span>
                    <input className={`w-28 pl-5 pr-2 py-1.5 rounded-md bg-white/[0.04] border text-right ${above ? 'border-amber-400/60' : 'border-white/10'}`} inputMode="decimal" value={it.price} aria-label="Promo price"
                      onChange={(e) => set('items', draft.items.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
                  </span>
                  <button type="button" className="p-2 text-white/40 hover:text-red-300" aria-label="Remove" onClick={() => set('items', draft.items.filter((_, j) => j !== i))}><X className="w-4 h-4" /></button>
                  {above && <span className="w-full text-[11px] text-amber-300">Not below the store price — it only applies where it beats the member price.</span>}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-x-8 gap-y-1 max-w-xl">
        <div className="flex-1 min-w-[12rem]"><Toggle label="On" checked={draft.active} onChange={(v) => set('active', v)} /></div>
        <div className="flex-1 min-w-[12rem]"><Toggle label="Stacks with others of its type" checked={draft.stackable} onChange={(v) => set('stackable', v)} /></div>
      </div>
      <div className="flex gap-2">
        <button type="button" className={btnPrimary} onClick={onSave}><Save className="w-4 h-4" /> {draft.id ? 'Save promotion' : 'Create promotion'}</button>
        <span className="self-center text-xs text-white/45">Reaches {reachMembers} member{reachMembers === 1 ? '' : 's'}{draft.audience === 'EVERYONE' ? ' + guests' : ''}</span>
        <button type="button" className={btnQuiet} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

/* ───────────────────────── Bulk adjust ───────────────────────── */

function BulkTab({ tiers, members }: { tiers: TierBenefitsMap; members: Record<PaidTier, number> }) {
  const [chosen, setChosen] = useState<PaidTier[]>([])
  const [points, setPoints] = useState('')
  const [credit, setCredit] = useState('')
  const [peptides, setPeptides] = useState('')
  const [days, setDays] = useState('')
  const [reason, setReason] = useState('')
  const [key, setKey] = useState(newKey)
  const [preview, setPreview] = useState<null | { count: number; sample: Array<{ name: string | null; email: string; tier: string }> }>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const adjustment = () => {
    const a: Record<string, unknown> = { reason }
    if (points.trim()) a.points = intOf(points)
    if (credit.trim()) a.creditCents = centsOf(credit)
    if (peptides.trim()) a.peptideCredits = intOf(peptides)
    if (days.trim()) a.extendDays = intOf(days)
    return a
  }
  const send = async (apply: boolean) => {
    const a = adjustment()
    if (Object.values(a).some((v) => typeof v === 'number' && Number.isNaN(v))) return setMsg({ kind: 'err', text: 'Whole numbers for points, credits and days; dollars for store credit (use − to take away).' })
    setBusy(true)
    setMsg(null)
    const res = await fetch('/api/admin/membership/bulk-adjust', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tiers: chosen, key, apply, adjustment: a }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setMsg({ kind: 'err', text: j.error ?? 'Failed' })
    if (!apply) return setPreview(j)
    setPreview(null)
    setKey(newKey())
    setMsg({ kind: j.failed?.length ? 'err' : 'ok', text: `Applied to ${j.applied} member${j.applied === 1 ? '' : 's'}${j.duplicates ? ` (${j.duplicates} already done)` : ''}${j.failed?.length ? `; ${j.failed.length} failed: ${j.failed.map((f: { email: string; error: string }) => `${f.email} — ${f.error}`).slice(0, 3).join('; ')}` : ''}.` })
  }
  const changed = () => setPreview(null)

  return (
    <div className="space-y-4 max-w-3xl">
      <p className="text-sm text-white/45">
        Give or take points, store credit or free-peptide credits, or extend renewals, for every active member of the
        chosen tiers. Use a minus sign to take away; balances never go below zero. Preview first; each member is adjusted
        once even if you press Apply twice.
      </p>
      <div className={`${card} space-y-4`}>
        <div className="flex flex-wrap gap-2">
          {PAID_TIERS.map((t) => {
            const on = chosen.includes(t)
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => { setChosen(on ? chosen.filter((x) => x !== t) : [...chosen, t]); changed() }}
                className={`px-3 min-h-[40px] rounded-lg text-sm border ${on ? 'bg-brand-500/20 border-brand-400 text-white' : 'border-white/10 text-white/60'}`}>
                {tiers[t].label} <span className="text-white/40">({members[t]})</span>
              </button>
            )
          })}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Field label="Points (±)"><input className={inputCls} inputMode="numeric" value={points} onChange={(e) => { setPoints(e.target.value); changed() }} placeholder="e.g. 500" /></Field>
          <Field label="Store credit $ (±)"><input className={inputCls} inputMode="decimal" value={credit} onChange={(e) => { setCredit(e.target.value); changed() }} placeholder="e.g. 10.00" /></Field>
          <Field label="Peptide credits (±)"><input className={inputCls} inputMode="numeric" value={peptides} onChange={(e) => { setPeptides(e.target.value); changed() }} placeholder="e.g. 1" /></Field>
          <Field label="Extend renewal (days)"><input className={inputCls} inputMode="numeric" value={days} onChange={(e) => { setDays(e.target.value); changed() }} placeholder="e.g. 30" /></Field>
        </div>
        <Field label="Reason (required — goes in the audit log and the member's statement)">
          <input className={inputCls} value={reason} onChange={(e) => { setReason(e.target.value); changed() }} maxLength={500} placeholder="e.g. Sorry for the shipping delay" />
        </Field>
        <Msg m={msg} />
        {preview && (
          <div className="rounded-xl border border-brand-400/30 p-4 space-y-2" data-testid="bulk-preview">
            <p className="font-semibold text-sm flex items-center gap-2">
              {preview.count === 0 ? <AlertTriangle className="w-4 h-4 text-amber-300" /> : <Users className="w-4 h-4 text-brand-400" />}
              {preview.count} active member{preview.count === 1 ? '' : 's'} will be adjusted
            </p>
            <ul className="text-sm text-white/60 max-h-48 overflow-auto">
              {preview.sample.map((s) => <li key={s.email}>{s.name ?? s.email} · {tiers[s.tier as PaidTier]?.label ?? s.tier}</li>)}
              {preview.count > preview.sample.length && <li className="text-white/40">…and {preview.count - preview.sample.length} more</li>}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnQuiet} disabled={busy || !chosen.length} onClick={() => send(false)}>Preview</button>
          <button type="button" className={btnPrimary} disabled={busy || !preview || !preview.count} onClick={() => send(true)}>
            {busy ? 'Working…' : preview ? `Apply to ${preview.count}` : 'Apply'}
          </button>
        </div>
      </div>
    </div>
  )
}
