'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { CheckCircle2, KeyRound, Loader2, RefreshCw, Search, XCircle } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'
import { cn } from '@/lib/utils'
import { ImageField } from '@/components/admin/vip/image-field'
import { AI_PROVIDERS, AI_PROVIDER_IDS, type AiProviderId } from '@/lib/ai/providers'
import type { ProviderSettingsView, AssistantSettings } from '@/lib/ai/config'

const input =
  'w-full px-3 py-2 rounded-xl bg-dark-700 border border-white/10 text-white text-sm placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500'
const label = 'block text-sm text-white/70'
const primaryBtn = 'inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50'
const ghostBtn = 'inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 disabled:opacity-50'

const fmt = (n: number) => n.toLocaleString('en-US')

export function AiAdminTabs() {
  const pathname = usePathname() || ''
  const tabs = [
    { href: '/admin/ai', label: 'Provider', exact: true },
    { href: '/admin/ai/assistants', label: 'Assistants' },
    { href: '/admin/ai/allowances', label: 'Allowances' },
    { href: '/admin/ai/usage', label: 'Usage' },
  ]
  return (
    <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-white/5 pb-px" aria-label="AI tools">
      {tabs.map((t) => {
        const on = t.exact ? pathname === t.href : pathname.startsWith(t.href)
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className={cn('shrink-0 border-b-2 px-3 py-2 text-sm font-medium', on ? 'border-brand-400 text-white' : 'border-transparent text-white/50 hover:text-white')}
          >
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}

function Saved({ msg, error }: { msg: string | null; error: string | null }) {
  if (error) return <span className="text-sm text-red-300" role="alert">{error}</span>
  if (msg) return <span className="text-sm text-emerald-300" role="status">{msg}</span>
  return null
}

// ─── provider ───────────────────────────────────────────────────────────────

export function ProviderForm({ initial }: { initial: ProviderSettingsView }) {
  const [view, setView] = useState(initial)
  const [provider, setProvider] = useState<AiProviderId>(initial.provider)
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl)
  const [model, setModel] = useState(initial.model)
  const [temperature, setTemperature] = useState(String(initial.temperature))
  const [maxOutputTokens, setMaxOutputTokens] = useState(String(initial.maxOutputTokens))
  const [timeoutSec, setTimeoutSec] = useState(String(Math.round(initial.timeoutMs / 1000)))
  const [inPrice, setInPrice] = useState(initial.inputPricePerM === null ? '' : String(initial.inputPricePerM))
  const [outPrice, setOutPrice] = useState(initial.outputPricePerM === null ? '' : String(initial.outputPricePerM))
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState<null | 'save' | 'test' | 'models' | 'clear'>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [models, setModels] = useState<string[] | null>(null)
  const [test, setTest] = useState<null | { ok: boolean; text: string }>(null)

  const meta = AI_PROVIDERS[provider]
  const targetChanged = view.keySet && (provider !== view.provider || baseUrl.trim() !== view.baseUrl)

  const draft = () => ({
    provider,
    baseUrl,
    model,
    temperature,
    maxOutputTokens,
    timeoutMs: Number(timeoutSec) * 1000,
    inputPricePerM: inPrice,
    outputPricePerM: outPrice,
    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
  })

  async function save(clearKey = false) {
    setBusy(clearKey ? 'clear' : 'save')
    setMsg(null)
    setError(null)
    const r = await adminFetch<{ provider: ProviderSettingsView }>('/api/admin/ai/provider', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(clearKey ? { ...draft(), apiKey: undefined, clearKey: true } : draft()),
    })
    setBusy(null)
    if (!r.ok) return setError(r.error)
    setView(r.data.provider)
    setApiKey('')
    setMsg(clearKey ? 'Key removed.' : 'Saved.')
  }

  async function runTest() {
    setBusy('test')
    setTest(null)
    const r = await adminFetch<{ ok: boolean; reply?: string; error?: string; detail?: string | null; usage?: { inputTokens: number; outputTokens: number }; ms?: number }>(
      '/api/admin/ai/provider/test',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft()) },
    )
    setBusy(null)
    if (!r.ok) return setTest({ ok: false, text: r.error })
    const d = r.data
    setTest(
      d.ok
        ? { ok: true, text: `Connected in ${d.ms} ms. Reply: “${d.reply}” (${d.usage?.inputTokens ?? 0} in / ${d.usage?.outputTokens ?? 0} out tokens).` }
        : { ok: false, text: `${d.error}${d.detail ? ` Provider said: ${d.detail}` : ''}` },
    )
  }

  async function fetchModels() {
    setBusy('models')
    setModels(null)
    setError(null)
    const r = await adminFetch<{ ok: boolean; models?: string[]; error?: string; detail?: string | null }>('/api/admin/ai/provider/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft()),
    })
    setBusy(null)
    if (!r.ok) return setError(r.error)
    if (!r.data.ok) return setError(`${r.data.error}${r.data.detail ? ` ${r.data.detail}` : ''}`)
    setModels(r.data.models ?? [])
  }

  return (
    <div className="space-y-6">
      <div className={cn('glass rounded-2xl p-4 text-sm', view.configured ? 'text-emerald-200' : 'text-amber-200')} data-testid="ai-provider-status">
        {view.configured ? (
          <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Ready: {AI_PROVIDERS[view.provider].label}, model {view.model}.</span>
        ) : (
          <span className="flex items-center gap-2">
            <XCircle className="h-4 w-4" aria-hidden="true" /> Not set up yet. Until it is, the store chat keeps using the server’s built-in Anthropic key (if one is set) and the Clubhouse assistant stays off.
          </span>
        )}
      </div>

      <form
        className="glass space-y-5 rounded-2xl p-5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            Provider
            <select value={provider} onChange={(e) => setProvider(e.target.value as AiProviderId)} className={cn(input, 'mt-1')}>
              {AI_PROVIDER_IDS.map((id) => (
                <option key={id} value={id}>{AI_PROVIDERS[id].label}</option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-white/40">{meta.hint}</span>
          </label>
          <label className={label}>
            Base URL {provider === 'OPENAI_COMPATIBLE' ? '(required)' : '(optional override)'}
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={cn(input, 'mt-1')} placeholder={meta.defaultBaseUrl || 'https://api.x.ai/v1'} inputMode="url" />
          </label>
        </div>

        <div>
          <span className={label}>API key</span>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm" data-testid="ai-key-status">
            <KeyRound className="h-4 w-4 text-white/40" aria-hidden="true" />
            {view.keySet ? (
              view.keyReadable ? (
                <span className="text-white/80">Set{view.keyLast4 ? `, ending …${view.keyLast4}` : ''}. Stored encrypted; it is never shown again.</span>
              ) : (
                <span className="text-amber-200">A key is stored but can no longer be read (the server secret changed). Enter it again.</span>
              )
            ) : (
              <span className="text-white/60">Not set{meta.keyRequired ? '' : ' (not needed if your server does not ask for one)'}.</span>
            )}
          </p>
          <input
            type="password"
            autoComplete="new-password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            className={cn(input, 'mt-2')}
            placeholder={view.keySet ? 'Type a new key to replace it' : 'Paste the API key'}
            aria-label="New API key"
          />
          {targetChanged && !apiKey.trim() && (
            <p className="mt-1 text-xs text-amber-200">Saving with a different provider or base URL removes the stored key (it is never sent anywhere it was not entered for). Paste the key for the new provider.</p>
          )}
          {view.keySet && (
            <button type="button" onClick={() => confirm('Remove the stored API key?') && save(true)} disabled={!!busy} className="mt-2 text-xs text-red-300 hover:text-red-200">
              {busy === 'clear' ? 'Removing…' : 'Remove stored key'}
            </button>
          )}
        </div>

        <div>
          <label className={label}>
            Model
            <div className="mt-1 flex gap-2">
              <input value={model} onChange={(e) => setModel(e.target.value)} className={input} placeholder="Model id" list="ai-model-options" />
              <button type="button" onClick={fetchModels} disabled={!!busy} className={ghostBtn}>
                {busy === 'models' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />} Fetch models
              </button>
            </div>
          </label>
          <datalist id="ai-model-options">{models?.map((m) => <option key={m} value={m} />)}</datalist>
          {models && (
            <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-white/10 p-2" data-testid="ai-model-list">
              {models.length === 0 ? (
                <p className="text-xs text-white/50">The provider listed no models for this key.</p>
              ) : (
                <ul className="flex flex-wrap gap-1.5">
                  {models.map((m) => (
                    <li key={m}>
                      <button type="button" onClick={() => setModel(m)} className={cn('rounded-lg px-2 py-1 text-xs', m === model ? 'bg-brand-500 text-white' : 'bg-white/5 text-white/70 hover:bg-white/10')}>
                        {m}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className={label}>
            Temperature (0–2)
            <input type="number" step="0.1" min={0} max={2} value={temperature} onChange={(e) => setTemperature(e.target.value)} className={cn(input, 'mt-1')} />
          </label>
          <label className={label}>
            Max output tokens per reply
            <input type="number" min={16} max={64000} value={maxOutputTokens} onChange={(e) => setMaxOutputTokens(e.target.value)} className={cn(input, 'mt-1')} />
          </label>
          <label className={label}>
            Timeout (seconds)
            <input type="number" min={5} max={300} value={timeoutSec} onChange={(e) => setTimeoutSec(e.target.value)} className={cn(input, 'mt-1')} />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            Input price, USD per 1M tokens (optional)
            <input type="number" step="0.01" min={0} value={inPrice} onChange={(e) => setInPrice(e.target.value)} className={cn(input, 'mt-1')} />
          </label>
          <label className={label}>
            Output price, USD per 1M tokens (optional)
            <input type="number" step="0.01" min={0} value={outPrice} onChange={(e) => setOutPrice(e.target.value)} className={cn(input, 'mt-1')} />
          </label>
          <p className="text-xs text-white/40 sm:col-span-2">Prices only feed the cost estimate on the Usage tab. Leave them empty to skip cost.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!!busy} className={primaryBtn}>
            {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
          </button>
          <button type="button" onClick={runTest} disabled={!!busy} className={ghostBtn}>
            {busy === 'test' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Test connection
          </button>
          <Saved msg={msg} error={error} />
        </div>
        {test && (
          <p className={cn('rounded-xl px-3 py-2 text-sm', test.ok ? 'bg-emerald-500/10 text-emerald-200' : 'bg-red-500/10 text-red-200')} role="status" data-testid="ai-test-result">
            {test.text}
          </p>
        )}
        <p className="text-xs text-white/40">Test and Fetch use what is in the form, so you can check before saving. The stored key is used unless you type a new one.</p>
      </form>
    </div>
  )
}

// ─── assistants ─────────────────────────────────────────────────────────────

export function AssistantForm({
  initial,
  tierLabels,
  defaultPrompt,
}: {
  initial: AssistantSettings
  tierLabels: Record<string, string>
  defaultPrompt: string
}) {
  const [a, setA] = useState(initial)
  const [temperature, setTemperature] = useState(initial.temperature === null ? '' : String(initial.temperature))
  const [maxTokens, setMaxTokens] = useState(initial.maxOutputTokens === null ? '' : String(initial.maxOutputTokens))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isClub = a.key === 'clubhouse'

  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true)
    setMsg(null)
    setError(null)
    const r = await adminFetch<{ assistant: AssistantSettings }>(`/api/admin/ai/assistants/${a.key}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: a.name,
        avatarUrl: a.avatarUrl ?? '',
        greeting: a.greeting,
        enabled: a.enabled,
        systemPrompt: a.systemPrompt,
        modelOverride: a.modelOverride ?? '',
        temperature: temperature === '' ? null : temperature,
        maxOutputTokens: maxTokens === '' ? null : maxTokens,
        tiers: a.tiers,
        useMemberContext: a.useMemberContext,
        ...extra,
      }),
    })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setA(r.data.assistant)
    setMsg('Saved.')
  }

  return (
    <form
      className="glass space-y-4 rounded-2xl p-5"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      data-testid={`ai-assistant-${a.key}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{isClub ? 'Clubhouse member assistant' : 'Store chat (vitalityproject.global)'}</h2>
        <label className="flex items-center gap-2 text-sm text-white/80">
          <input type="checkbox" checked={a.enabled} onChange={(e) => setA({ ...a, enabled: e.target.checked })} /> On
        </label>
      </div>
      <p className="text-sm text-white/50">
        {isClub
          ? 'Members use it at vitalityproject.vip/assistant. Each call counts against their monthly token allowance (Allowances tab).'
          : 'The chat bubble on every store page. Anonymous shoppers can use it; it is rate limited per visitor. Transcripts are under AI chat transcripts.'}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>
          Name
          <input value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} className={cn(input, 'mt-1')} maxLength={60} />
        </label>
        <label className={label}>
          Model override (optional)
          <input value={a.modelOverride ?? ''} onChange={(e) => setA({ ...a, modelOverride: e.target.value })} className={cn(input, 'mt-1')} placeholder="Uses the provider’s model" />
        </label>
      </div>
      {isClub && <ImageField value={a.avatarUrl ?? ''} onChange={(v) => setA({ ...a, avatarUrl: v || null })} labelText="Avatar (optional)" hint="Square image. Shown beside each reply." />}
      <label className={label}>
        Greeting
        <textarea value={a.greeting} onChange={(e) => setA({ ...a, greeting: e.target.value })} rows={2} className={cn(input, 'mt-1')} maxLength={1000} />
      </label>
      <label className={label}>
        System prompt
        <textarea value={a.systemPrompt} onChange={(e) => setA({ ...a, systemPrompt: e.target.value })} rows={14} className={cn(input, 'mt-1 font-mono text-xs leading-relaxed')} />
      </label>
      <div className="flex flex-wrap items-center gap-3 text-xs text-white/45">
        <span>{a.systemPrompt.length.toLocaleString()} characters. Keep the research-use-only and no-medical-advice rules in it.</span>
        {a.systemPrompt !== defaultPrompt && (
          <button type="button" onClick={() => confirm('Replace the prompt with the built-in default?') && save({ resetPrompt: true })} className="text-brand-300 hover:text-brand-200">
            Restore default prompt
          </button>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>
          Temperature override (optional)
          <input type="number" step="0.1" min={0} max={2} value={temperature} onChange={(e) => setTemperature(e.target.value)} className={cn(input, 'mt-1')} placeholder="Provider default" />
        </label>
        <label className={label}>
          Max output tokens override (optional)
          <input type="number" min={16} max={64000} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} className={cn(input, 'mt-1')} placeholder="Provider default" />
        </label>
      </div>
      {isClub && (
        <>
          <fieldset>
            <legend className={label}>Who can use it</legend>
            <div className="mt-2 flex flex-wrap gap-4">
              {(['CLUB', 'PLUS', 'PREMIUM'] as const).map((t) => (
                <label key={t} className="flex items-center gap-2 text-sm text-white/80">
                  <input
                    type="checkbox"
                    checked={a.tiers.includes(t)}
                    onChange={(e) => setA({ ...a, tiers: e.target.checked ? [...a.tiers, t] : a.tiers.filter((x) => x !== t) })}
                  />
                  {tierLabels[t] ?? t}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-white/40">A member with a personal override on the Allowances tab can use it whatever their level.</p>
          </fieldset>
          <label className="flex items-start gap-2 text-sm text-white/80">
            <input type="checkbox" className="mt-1" checked={a.useMemberContext} onChange={(e) => setA({ ...a, useMemberContext: e.target.checked })} />
            <span>
              Use member context
              <span className="block text-xs text-white/45">Adds a short summary of the member’s own current program and last 14 days of check-ins to the prompt, so answers fit them. Their own data only.</span>
            </span>
          </label>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
        </button>
        <Saved msg={msg} error={error} />
        {!a.saved && <span className="text-xs text-white/40">Using the built-in settings until you save.</span>}
      </div>
    </form>
  )
}

// ─── allowances ─────────────────────────────────────────────────────────────

type TierAllowanceView = Record<'CLUB' | 'PLUS' | 'PREMIUM', { monthlyTokens: number; unlimited: boolean; saved: boolean }>

export function TierAllowanceForm({ initial, tierLabels }: { initial: TierAllowanceView; tierLabels: Record<string, string> }) {
  const router = useRouter()
  const [rows, setRows] = useState(() =>
    Object.fromEntries((Object.keys(initial) as (keyof TierAllowanceView)[]).map((t) => [t, { tokens: String(initial[t].monthlyTokens), unlimited: initial[t].unlimited }])) as Record<
      keyof TierAllowanceView,
      { tokens: string; unlimited: boolean }
    >,
  )
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setMsg(null)
    setError(null)
    const tiers = Object.fromEntries(Object.entries(rows).map(([t, v]) => [t, { monthlyTokens: v.tokens, unlimited: v.unlimited }]))
    const r = await adminFetch('/api/admin/ai/allowances', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tiers }) })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setMsg('Saved.')
    router.refresh()
  }

  return (
    <form
      className="glass space-y-4 rounded-2xl p-5"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      data-testid="ai-tier-allowances"
    >
      <h2 className="text-lg font-semibold">Monthly tokens per level</h2>
      <p className="text-sm text-white/50">Tokens are what the provider counts (prompt + reply). 0 = no access. Allowances reset at midnight on the 1st, Clubhouse time.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {(Object.keys(rows) as (keyof TierAllowanceView)[]).map((t) => (
          <div key={t} className="rounded-xl border border-white/10 p-3">
            <p className="text-sm font-semibold">{tierLabels[t] ?? t}</p>
            <input
              type="number"
              min={0}
              step={1000}
              value={rows[t].tokens}
              disabled={rows[t].unlimited}
              onChange={(e) => setRows({ ...rows, [t]: { ...rows[t], tokens: e.target.value } })}
              className={cn(input, 'mt-2 disabled:opacity-50')}
              aria-label={`${tierLabels[t] ?? t} monthly tokens`}
            />
            <label className="mt-2 flex items-center gap-2 text-xs text-white/70">
              <input type="checkbox" checked={rows[t].unlimited} onChange={(e) => setRows({ ...rows, [t]: { ...rows[t], unlimited: e.target.checked } })} /> Unlimited
            </label>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
        </button>
        <Saved msg={msg} error={error} />
      </div>
    </form>
  )
}

export function MemberFinder() {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<{ id: string; email: string; name: string | null; tier: string }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function search(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await adminFetch<{ members: { id: string; email: string; name: string | null; tier: string }[] }>(`/api/admin/ai/members?q=${encodeURIComponent(q)}`)
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setRows(r.data.members)
  }
  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="text-lg font-semibold">Give a member a custom allowance</h2>
      <form onSubmit={search} className="mt-3 flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} className={input} placeholder="Email or name" aria-label="Find a member" />
        <button type="submit" disabled={busy || q.trim().length < 2} className={ghostBtn}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />} Find
        </button>
      </form>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
      {rows && (
        <ul className="mt-3 divide-y divide-white/5">
          {rows.length === 0 && <li className="py-2 text-sm text-white/50">No one matches.</li>}
          {rows.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate">
                {u.name ? `${u.name} · ` : ''}
                <span className="text-white/60">{u.email}</span>
              </span>
              <Link href={`/admin/ai/usage/${u.id}`} className="shrink-0 text-brand-300 hover:text-brand-200">
                Open
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function MemberOverrideForm({
  userId,
  initial,
}: {
  userId: string
  initial: { customMonthly: number | null; unlimited: boolean; extraTokens: number; extraPeriod: string | null; note: string | null } | null
}) {
  const router = useRouter()
  const [custom, setCustom] = useState(initial?.customMonthly === null || initial?.customMonthly === undefined ? '' : String(initial.customMonthly))
  const [unlimited, setUnlimited] = useState(initial?.unlimited ?? false)
  const [add, setAdd] = useState('')
  const [note, setNote] = useState(initial?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function call(method: 'PUT' | 'DELETE', body?: unknown) {
    setBusy(true)
    setMsg(null)
    setError(null)
    const r = await adminFetch(`/api/admin/ai/members/${encodeURIComponent(userId)}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setMsg(method === 'DELETE' ? 'Back to the level allowance.' : 'Saved.')
    if (method === 'DELETE') {
      setCustom('')
      setUnlimited(false)
      setNote('')
    }
    setAdd('')
    router.refresh()
  }

  return (
    <form
      className="glass space-y-4 rounded-2xl p-5"
      onSubmit={(e) => {
        e.preventDefault()
        void call('PUT', { customMonthly: custom === '' ? null : custom, unlimited, note, ...(add.trim() ? { addExtra: add } : {}) })
      }}
      data-testid="ai-member-override"
    >
      <h2 className="text-lg font-semibold">Override for this member</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>
          Custom monthly tokens
          <input type="number" min={0} step={1000} value={custom} disabled={unlimited} onChange={(e) => setCustom(e.target.value)} className={cn(input, 'mt-1 disabled:opacity-50')} placeholder="Empty = their level’s allowance" />
        </label>
        <label className={label}>
          Add extra tokens for this month
          <input type="number" min={0} step={1000} value={add} onChange={(e) => setAdd(e.target.value)} className={cn(input, 'mt-1')} />
          {initial && initial.extraTokens > 0 && <span className="mt-1 block text-xs text-white/45">Already granted this month: {fmt(initial.extraTokens)}</span>}
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-white/80">
        <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} /> Unlimited
      </label>
      <label className={label}>
        Note (only the team sees it)
        <input value={note} onChange={(e) => setNote(e.target.value)} className={cn(input, 'mt-1')} maxLength={300} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
        </button>
        {initial && (
          <button type="button" disabled={busy} onClick={() => confirm('Remove this member’s override?') && call('DELETE')} className={ghostBtn}>
            Remove override
          </button>
        )}
        <Saved msg={msg} error={error} />
      </div>
    </form>
  )
}
