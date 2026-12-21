'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Save, Loader2, ShieldCheck, Eye, EyeOff } from 'lucide-react'

type Settings = {
  // General
  siteName: string
  siteEmail: string
  // Affiliate
  affiliateCookieDays: string
  defaultCommissionRate: string
  // Storefront
  freeShippingThreshold: string
  lowStockThreshold: string
  maintenanceMode: string
  // Refer a friend
  referralRewardReferrer: string
  referralRewardFriend: string

  // Fulfillment
  fulfillmentAutoNotify: string
  returnsEnabled: string
  returnWindowDays: string

  // Zelle
  zelleEmail: string
  zelleDisplayName: string
  zellePhone: string

  // ACH (recipient: customers wire to this)
  achBankName: string
  achAccountName: string
  achRouting: string
  achAccount: string

  // Wire
  wireBankName: string
  wireBeneficiary: string
  wireAccount: string
  wireRouting: string
  wireSwift: string

  // Alerts & contacts (blank = server env var, then built-in default)
  adminEmail: string
  ownerSmsNumber: string
  fulfillmentEmail: string
  emailReplyTo: string
  companyAddress: string
}

/** What the site uses when a field is blank (from GET /api/admin/settings). */
type Fallbacks = Partial<Record<keyof Settings, string>>

const DEFAULTS: Settings = {
  siteName: '',
  siteEmail: '',
  affiliateCookieDays: '',
  defaultCommissionRate: '',
  freeShippingThreshold: '',
  lowStockThreshold: '',
  maintenanceMode: '',
  referralRewardReferrer: '',
  referralRewardFriend: '',
  fulfillmentAutoNotify: '',
  returnsEnabled: '',
  returnWindowDays: '',
  zelleEmail: '',
  zelleDisplayName: 'The Vitality Project',
  zellePhone: '',
  achBankName: '',
  achAccountName: '',
  achRouting: '',
  achAccount: '',
  wireBankName: '',
  wireBeneficiary: '',
  wireAccount: '',
  wireRouting: '',
  wireSwift: '',
  adminEmail: '',
  ownerSmsNumber: '',
  fulfillmentEmail: '',
  emailReplyTo: '',
  companyAddress: '',
}

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS)
  const [fallbacks, setFallbacks] = useState<Fallbacks>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savedKey, setSavedKey] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [showAchAccount, setShowAchAccount] = useState(false)
  const [showWireAccount, setShowWireAccount] = useState(false)

  useEffect(() => {
    fetch('/api/admin/settings')
      .then(async (r) => {
        if (!r.ok) throw new Error(`Could not load saved settings (${r.status}) — showing defaults`)
        return r.json()
      })
      .then((data: Record<string, string> & { __defaults?: Fallbacks }) => {
        const { __defaults, ...saved } = data
        setFallbacks(__defaults ?? {})
        setSettings((s) => ({ ...s, ...saved }))
      })
      .catch((err) => setSaveError(err instanceof Error ? err.message : 'Could not load saved settings'))
      .finally(() => setLoading(false))
  }, [])

  async function saveSection(sectionKey: string, keys: (keyof Settings)[]) {
    setSaving(true)
    setSaveError(null)
    try {
      const partial = Object.fromEntries(keys.map((k) => [k, settings[k]]))
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      })
      if (res.ok) {
        setSavedKey(sectionKey)
        setTimeout(() => setSavedKey((k) => (k === sectionKey ? null : k)), 2200)
      } else {
        const d = await res.json().catch(() => null)
        setSaveError(typeof d?.error === 'string' ? d.error : `Save failed (${res.status})`)
      }
    } catch {
      setSaveError('Save failed — check your connection and try again')
    } finally {
      setSaving(false)
    }
  }

  const s = (field: keyof Settings) => ({
    value: settings[field] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setSettings({ ...settings, [field]: e.target.value }),
  })

  /** One-line hint: what the field does, and what is used while it is blank. */
  const hint = (field: keyof Settings, what: string) => {
    const fb = fallbacks[field]
    return settings[field]?.trim() || !fb ? what : `${what} Blank uses: ${fb}`
  }
  const fb = (field: keyof Settings) => fallbacks[field] || undefined

  const maskAccount = (v: string) =>
    v.length <= 4 ? v : `••••••${v.slice(-4)}`

  if (loading) {
    return (
      <div className="max-w-3xl py-12 flex items-center gap-3 text-white/50">
        <Loader2 className="w-5 h-5 animate-spin" />
        Loading settings…
      </div>
    )
  }

  return (
    <div className="max-w-3xl">
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-white/40 mt-1">
          Site configuration, payment details, and operational preferences.
        </p>
      </div>

      {saveError && (
        <p role="alert" className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {saveError}
        </p>
      )}

      <div className="space-y-6">
        {/* General */}
        <Section
          title="General"
          subtitle="Public-facing identity"
          onSave={() => saveSection('general', ['siteName', 'siteEmail'])}
          saving={saving}
          savedNow={savedKey === 'general'}
        >
          <Input
            label="Site Name"
            {...s('siteName')}
            placeholder={fb('siteName')}
            hint={hint('siteName', 'Used in browser tab titles, link previews and email headers.')}
          />
          <Input
            label="Contact Email"
            type="email"
            {...s('siteEmail')}
            placeholder={fb('siteEmail')}
            hint={hint('siteEmail', 'The public contact address shown on the store and in emails.')}
          />
        </Section>

        {/* Financials — Zelle */}
        <Section
          title="Payment · Zelle"
          subtitle="Customers paying by Zelle are routed to this address"
          accent
          onSave={() =>
            saveSection('zelle', ['zelleEmail', 'zelleDisplayName', 'zellePhone'])
          }
          saving={saving}
          savedNow={savedKey === 'zelle'}
        >
          <Input
            label="Display name (what customers see in their bank)"
            {...s('zelleDisplayName')}
            placeholder="The Vitality Project"
          />
          <Input
            label="Zelle tag or email"
            type="text"
            {...s('zelleEmail')}
            placeholder="thevitalityproject"
          />
          <Input
            label="Zelle phone (shown first to customers)"
            type="tel"
            {...s('zellePhone')}
            placeholder="+1 555 555 5555"
          />
          <Note>
            One of <strong>phone or tag/email</strong> must be set, and it must be
            registered with your bank for Zelle. Customers will see this on
            their order confirmation and on the in-app checkout page.
          </Note>
        </Section>

        {/* Financials — ACH */}
        <Section
          title="Payment · ACH transfer"
          subtitle="Shown only on wholesale orders and wholesale order emails — never at retail checkout — once routing and account numbers are filled in"
          accent
          onSave={() =>
            saveSection('ach', [
              'achBankName',
              'achAccountName',
              'achRouting',
              'achAccount',
            ])
          }
          saving={saving}
          savedNow={savedKey === 'ach'}
        >
          <Input
            label="Bank name"
            {...s('achBankName')}
            placeholder="Chase Business Banking"
          />
          <Input
            label="Account holder name"
            {...s('achAccountName')}
            placeholder="The Vitality Project LLC"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Routing number (9 digits)"
              {...s('achRouting')}
              placeholder="111000025"
            />
            <div className="relative">
              <Input
                label="Account number"
                type={showAchAccount ? 'text' : 'password'}
                {...s('achAccount')}
                placeholder="•••••••••••"
              />
              <button
                type="button"
                onClick={() => setShowAchAccount((v) => !v)}
                className="absolute right-3 top-[34px] text-white/40 hover:text-white/80"
                aria-label={showAchAccount ? 'Hide' : 'Show'}
              >
                {showAchAccount ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
          {settings.achAccount && !showAchAccount && (
            <p className="text-xs text-white/40">
              Stored: {maskAccount(settings.achAccount)}
            </p>
          )}
        </Section>

        {/* Financials — Wire */}
        <Section
          title="Payment · Wire transfer"
          subtitle="Shown only on wholesale orders and wholesale order emails, once routing and account numbers are filled in"
          accent
          onSave={() =>
            saveSection('wire', [
              'wireBankName',
              'wireBeneficiary',
              'wireAccount',
              'wireRouting',
              'wireSwift',
            ])
          }
          saving={saving}
          savedNow={savedKey === 'wire'}
        >
          <Input
            label="Beneficiary (legal entity name)"
            {...s('wireBeneficiary')}
            placeholder="The Vitality Project LLC"
          />
          <Input label="Bank name" {...s('wireBankName')} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Routing / ABA" {...s('wireRouting')} />
            <div className="relative">
              <Input
                label="Account number"
                type={showWireAccount ? 'text' : 'password'}
                {...s('wireAccount')}
              />
              <button
                type="button"
                onClick={() => setShowWireAccount((v) => !v)}
                className="absolute right-3 top-[34px] text-white/40 hover:text-white/80"
                aria-label={showWireAccount ? 'Hide' : 'Show'}
              >
                {showWireAccount ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
          <Input
            label="SWIFT / BIC (international only)"
            {...s('wireSwift')}
            placeholder="CHASUS33"
          />
        </Section>

        {/* Affiliate */}
        <Section
          title="Affiliate Program"
          subtitle="Default commission and tracking duration"
          onSave={() =>
            saveSection('affiliate', [
              'defaultCommissionRate',
              'affiliateCookieDays',
            ])
          }
          saving={saving}
          savedNow={savedKey === 'affiliate'}
        >
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Default Commission (%)"
              type="number"
              min={0}
              max={100}
              step="0.1"
              {...s('defaultCommissionRate')}
              placeholder={fb('defaultCommissionRate')}
              hint={hint('defaultCommissionRate', 'Starting rate for new affiliates. Existing affiliates keep theirs.')}
            />
            <Input
              label="Cookie Duration (days)"
              type="number"
              min={1}
              max={365}
              step="1"
              {...s('affiliateCookieDays')}
              placeholder={fb('affiliateCookieDays')}
              hint={hint('affiliateCookieDays', 'How long a referral link click is remembered (1–365).')}
            />
          </div>
        </Section>

        {/* Refer a friend */}
        <Section
          title="Refer a Friend"
          subtitle="Store credit for customers who bring a friend (separate from affiliates). Both 0 = programme off and hidden."
          onSave={() => saveSection('referral', ['referralRewardReferrer', 'referralRewardFriend'])}
          saving={saving}
          savedNow={savedKey === 'referral'}
        >
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Reward to the customer who referred ($)"
              type="number"
              min={0}
              max={1000}
              step="0.01"
              {...s('referralRewardReferrer')}
              placeholder="0"
              hint="Store credit, once, when the friend's first store order is marked paid."
            />
            <Input
              label="Reward to the friend ($)"
              type="number"
              min={0}
              max={1000}
              step="0.01"
              {...s('referralRewardFriend')}
              placeholder="0"
              hint="Store credit to the new customer at the same moment. Referrals list: Admin → Referrals."
            />
          </div>
        </Section>

        {/* Storefront */}
        <Section
          title="Storefront"
          subtitle="Shipping and operational toggles"
          onSave={() =>
            saveSection('storefront', [
              'freeShippingThreshold',
              'lowStockThreshold',
              'maintenanceMode',
            ])
          }
          saving={saving}
          savedNow={savedKey === 'storefront'}
        >
          <Input
            label="Free Shipping Threshold ($)"
            type="number"
            {...s('freeShippingThreshold')}
            placeholder="0 = always charge"
          />
          <Input
            label="Low-stock alert level (units)"
            type="number"
            min={0}
            max={1000}
            step="1"
            {...s('lowStockThreshold')}
            placeholder={fb('lowStockThreshold')}
            hint={hint('lowStockThreshold', 'A size at or below this many units shows as low stock on the dashboard and in the daily stock alert.')}
          />
          <label className="flex items-center gap-3 cursor-pointer pt-2">
            <input
              type="checkbox"
              checked={settings.maintenanceMode === 'true'}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  maintenanceMode: e.target.checked ? 'true' : '',
                })
              }
              className="w-4 h-4 rounded accent-brand-500"
            />
            <div>
              <p className="text-sm font-medium">Maintenance mode</p>
              <p className="text-xs text-white/40">
                Store visitors see a &ldquo;We&rsquo;ll be back shortly&rdquo; page. Signed-in admins still
                see the store; the clubhouse is not affected.
              </p>
            </div>
          </label>
        </Section>

        {/* Fulfillment */}
        <Section
          title="Fulfillment"
          subtitle="Drop-ship pipeline routing"
          onSave={() => saveSection('fulfillment', ['fulfillmentAutoNotify', 'returnsEnabled', 'returnWindowDays'])}
          saving={saving}
          savedNow={savedKey === 'fulfillment'}
        >
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.fulfillmentAutoNotify === 'true'}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  fulfillmentAutoNotify: e.target.checked ? 'true' : '',
                })
              }
              className="w-4 h-4 mt-0.5 rounded accent-brand-500"
            />
            <div>
              <p className="text-sm font-medium">Auto-notify supplier on payment</p>
              <p className="text-xs text-white/40 mt-1 leading-relaxed">
                When ON, marking an order paid emails the fulfillment address
                (Alerts &amp; contacts below) — or pushes to NetSuite if creds are set —
                with full order details for drop-shipping.
                <br />
                When OFF (current manual-fulfillment phase), Fulfillment rows
                still get created but the supplier is not notified — admin
                ships manually and receives a "ready to ship" email instead.
              </p>
            </div>
          </label>
          <label className="flex items-start gap-3 cursor-pointer pt-2">
            <input
              type="checkbox"
              checked={settings.returnsEnabled === 'true'}
              onChange={(e) => setSettings({ ...settings, returnsEnabled: e.target.checked ? 'true' : '' })}
              className="w-4 h-4 mt-0.5 rounded accent-brand-500"
            />
            <div>
              <p className="text-sm font-medium">Customers can request returns</p>
              <p className="text-xs text-white/40 mt-1 leading-relaxed">
                Off by default: the published shipping &amp; refund policy says all sales are final. Turn this on only
                after changing that policy — customers then see &ldquo;Request a return&rdquo; on paid orders, and
                requests land in Returns for you to approve or reject.
              </p>
            </div>
          </label>
          <Input
            label="Return window (days after the order)"
            type="number"
            min={1}
            max={365}
            step="1"
            {...s('returnWindowDays')}
            placeholder={fb('returnWindowDays')}
            hint={hint('returnWindowDays', 'How long after an order is placed a return can be requested (1–365).')}
          />
        </Section>

        {/* Alerts & contacts */}
        <Section
          title="Alerts & contacts"
          subtitle="Where store alerts and emails go. Blank fields use the server default shown."
          onSave={() =>
            saveSection('contacts', [
              'adminEmail',
              'ownerSmsNumber',
              'fulfillmentEmail',
              'emailReplyTo',
              'companyAddress',
            ])
          }
          saving={saving}
          savedNow={savedKey === 'contacts'}
        >
          <Input
            label="Owner alert email"
            type="email"
            {...s('adminEmail')}
            placeholder={fb('adminEmail')}
            hint={hint('adminEmail', 'Gets new-order, application and low-stock alerts.')}
          />
          <Input
            label="Owner alert phone (text messages)"
            type="tel"
            {...s('ownerSmsNumber')}
            placeholder={fb('ownerSmsNumber')}
            hint={hint('ownerSmsNumber', 'Gets a text for new orders and applications. Blank = no texts.')}
          />
          <Input
            label="Fulfillment email"
            type="email"
            {...s('fulfillmentEmail')}
            placeholder={fb('fulfillmentEmail')}
            hint={hint('fulfillmentEmail', 'Receives the pick-and-ship email for each paid order.')}
          />
          <Input
            label="Reply-to email"
            type="email"
            {...s('emailReplyTo')}
            placeholder={settings.siteEmail.trim() || fb('emailReplyTo')}
            hint={
              settings.emailReplyTo.trim()
                ? 'Where customer replies to store emails go.'
                : `Where customer replies to store emails go. Blank uses: ${settings.siteEmail.trim() || fallbacks.emailReplyTo || 'the contact email'}`
            }
          />
          <Input
            label="Company address (email footer)"
            {...s('companyAddress')}
            placeholder={fb('companyAddress')}
            hint={hint('companyAddress', 'Printed at the bottom of every store email.')}
          />
        </Section>

        <TaxSection />
      </div>
    </div>
  )
}

type TaxData = {
  defaults: Record<string, number>
  overrides: Record<string, number>
  b2bExempt: boolean
  maxRate: number
}

const fmtPct = (rate: number) => `${+(rate * 100).toFixed(4)}%`

/** Sales tax: per-state overrides of the built-in rates, and the business-order exemption. */
function TaxSection() {
  const [data, setData] = useState<TaxData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState('')
  const [rate, setRate] = useState('')
  const [edits, setEdits] = useState<Record<string, string>>({})

  async function load() {
    const r = await fetch('/api/admin/tax')
    if (!r.ok) throw new Error(`Could not load tax settings (${r.status})`)
    const d: TaxData = await r.json()
    setData(d)
    setEdits(Object.fromEntries(Object.entries(d.overrides).map(([k, v]) => [k, String(+(v * 100).toFixed(4))])))
  }

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : 'Could not load tax settings'))
  }, [])

  async function call(method: 'POST' | 'DELETE' | 'PUT', body: unknown) {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/admin/tax', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!r.ok) {
        const d = await r.json().catch(() => null)
        setError(typeof d?.error === 'string' ? d.error : `Save failed (${r.status})`)
        return false
      }
      await load()
      return true
    } catch {
      setError('Save failed — check your connection and try again')
      return false
    } finally {
      setBusy(false)
    }
  }

  const valid = (v: string) => {
    const n = Number(v)
    return v.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= (data?.maxRate ?? 0.2) * 100
  }

  const states = data ? Object.keys(data.defaults).sort() : []
  const overridden = data ? Object.keys(data.overrides).sort() : []

  return (
    <div className="glass rounded-2xl p-6 space-y-4">
      <div>
        <h2 className="font-semibold">Sales tax</h2>
        <p className="text-xs text-white/40 mt-0.5">
          Each state uses its built-in rate unless you set your own here. Rates apply to new orders at checkout.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {error}
        </p>
      )}

      {!data ? (
        <div className="flex items-center gap-2 text-sm text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading tax settings…
        </div>
      ) : (
        <>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={data.b2bExempt}
              disabled={busy}
              onChange={(e) => void call('PUT', { b2bExempt: e.target.checked })}
              className="w-4 h-4 mt-0.5 rounded accent-brand-500"
            />
            <div>
              <p className="text-sm font-medium">Business orders are tax-exempt</p>
              <p className="text-xs text-white/40">
                When on, no sales tax is charged on orders placed for a business (clinic) account. Saves right away.
              </p>
            </div>
          </label>

          {overridden.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-white/40">
                    <th className="py-2 pr-4 font-medium">State</th>
                    <th className="py-2 pr-4 font-medium">Built-in rate</th>
                    <th className="py-2 pr-4 font-medium">Your rate (%)</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {overridden.map((st) => (
                    <tr key={st}>
                      <td className="py-2 pr-4 font-mono">{st}</td>
                      <td className="py-2 pr-4 text-white/50">{fmtPct(data.defaults[st] ?? 0)}</td>
                      <td className="py-2 pr-4">
                        <input
                          aria-label={`${st} tax rate percent`}
                          type="number"
                          min={0}
                          max={data.maxRate * 100}
                          step="0.001"
                          value={edits[st] ?? ''}
                          onChange={(e) => setEdits({ ...edits, [st]: e.target.value })}
                          className="w-28 px-3 py-1.5 rounded-lg bg-dark-700 border border-white/10 text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                        />
                      </td>
                      <td className="py-2 text-right whitespace-nowrap space-x-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy || !valid(edits[st] ?? '')}
                          onClick={() => void call('POST', { state: st, ratePercent: Number(edits[st]) })}
                        >
                          Save
                        </Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void call('DELETE', { state: st })}>
                          Remove
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-white/50">No state overrides — every state uses its built-in rate.</p>
          )}

          <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-white/5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="tax-state" className="text-sm font-medium text-white/70">State</label>
              <select
                id="tax-state"
                value={state}
                onChange={(e) => {
                  setState(e.target.value)
                  setRate('')
                }}
                className="px-3 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="">Choose…</option>
                {states.map((st) => (
                  <option key={st} value={st}>
                    {st} — built-in {fmtPct(data.defaults[st])}
                    {data.overrides[st] !== undefined ? ` (yours ${fmtPct(data.overrides[st])})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-40">
              <Input
                label="Rate (%)"
                type="number"
                min={0}
                max={data.maxRate * 100}
                step="0.001"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                placeholder={state ? String(+(data.defaults[state] * 100).toFixed(4)) : undefined}
              />
            </div>
            <Button
              size="sm"
              disabled={busy || !state || !valid(rate)}
              onClick={async () => {
                if (await call('POST', { state, ratePercent: Number(rate) })) {
                  setState('')
                  setRate('')
                }
              }}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Set rate
            </Button>
            <p className="w-full text-xs text-white/40">From 0 to {data.maxRate * 100}%. Remove an override to go back to the built-in rate.</p>
          </div>
        </>
      )}
    </div>
  )
}

function Section({
  title,
  subtitle,
  children,
  accent,
  onSave,
  saving,
  savedNow,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
  accent?: boolean
  onSave: () => void
  saving: boolean
  savedNow: boolean
}) {
  return (
    <div
      className={`rounded-2xl p-6 space-y-4 ${
        accent
          ? 'glass border-brand-500/30 bg-gradient-to-b from-brand-500/[0.04] to-transparent'
          : 'glass'
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            {accent && (
              <ShieldCheck className="w-4 h-4 text-brand-400" />
            )}
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-white/40 mt-0.5">{subtitle}</p>
          )}
        </div>
        <Button
          onClick={onSave}
          disabled={saving}
          size="sm"
          variant={savedNow ? 'secondary' : 'primary'}
        >
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          {savedNow ? 'Saved' : 'Save'}
        </Button>
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3 text-xs leading-relaxed text-white/50">
      {children}
    </div>
  )
}
