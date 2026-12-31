'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Copy, Dumbbell, Loader2, Minus, Plus, Search, Trash2, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { api, browserTz, ErrorText } from '@/components/vip/fitness/actions'
import { btnGhost, btnPrimary } from '@/components/vip/fitness/styles'
import { fromMl, toMl, type Units } from '@/lib/vip/fitness/units'

/** Client pieces of the daily food log (mobile-first, 44px+ targets). */

const field = 'vip-focus h-11 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 text-base text-white placeholder:text-white/40'
const fmt = (n: number, dp = 0) => (Math.round(n * 10 ** dp) / 10 ** dp).toLocaleString('en-US')

interface MacrosLite {
  kcal: number
  protein: number
  carbs: number
  fat: number
}
interface FoodHit {
  id: string
  name: string
  brand: string | null
  servingSize: number
  servingUnit: string
  macros: MacrosLite
  own: boolean
}
interface MealHit {
  id: string
  name: string
  tags: string[]
  macros: MacrosLite
}

function MacroLine({ m, qty = 1 }: { m: MacrosLite; qty?: number }) {
  return (
    <span className="tabular-nums">
      {fmt(m.kcal * qty)} kcal · P {fmt(m.protein * qty, 1)} · C {fmt(m.carbs * qty, 1)} · F {fmt(m.fat * qty, 1)}
    </span>
  )
}

function QtyInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const step = (d: number) => onChange(Math.max(0.25, Math.round((value + d) * 4) / 4))
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <button type="button" onClick={() => step(-0.5)} className="vip-focus grid h-11 w-11 place-items-center rounded-xl border border-white/12 text-white/75 hover:bg-white/[0.06]" aria-label="Less">
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="decimal"
        min={0.25}
        max={100}
        step={0.25}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="vip-focus h-11 w-16 rounded-xl border border-white/12 bg-white/[0.04] text-center text-base tabular-nums text-white"
        aria-label={`${label} (servings)`}
      />
      <button type="button" onClick={() => step(0.5)} className="vip-focus grid h-11 w-11 place-items-center rounded-xl border border-white/12 text-white/75 hover:bg-white/[0.06]" aria-label="More">
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )
}

// ─── Add food / meal / quick add ────────────────────────────────────────────

export function AddFood({ date, slots, defaultSlot }: { date: string; slots: string[]; defaultSlot: string }) {
  const router = useRouter()
  const [tab, setTab] = useState<'search' | 'quick'>('search')
  const [slot, setSlot] = useState(defaultSlot)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ foods: FoodHit[]; meals: MealHit[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [picked, setPicked] = useState<{ kind: 'food' | 'meal'; id: string } | null>(null)
  const [qty, setQty] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [quick, setQuick] = useState({ name: '', kcal: '', protein: '', carbs: '', fat: '' })
  const seq = useRef(0)

  useEffect(() => {
    if (tab !== 'search') return
    const n = ++seq.current
    const t = setTimeout(async () => {
      setLoading(true)
      const r = await api<{ foods: FoodHit[]; meals: MealHit[] }>(`/api/vip/nutrition/foods?q=${encodeURIComponent(q)}`, 'GET')
      if (n !== seq.current) return
      setLoading(false)
      if (r.ok) setHits({ foods: r.data.foods, meals: r.data.meals })
      else setError(r.data.error ?? 'Search failed')
    }, q ? 220 : 0)
    return () => clearTimeout(t)
  }, [q, tab])

  async function add(body: Record<string, unknown>, label: string) {
    setBusy(true)
    setError(null)
    setDone(null)
    const r = await api('/api/vip/nutrition/entries', 'POST', { date, slot, tz: browserTz(), ...body })
    setBusy(false)
    if (!r.ok) return setError(r.data.error ?? 'Could not add that')
    setDone(`Added ${label}`)
    setPicked(null)
    setQty(1)
    router.refresh()
  }

  const num = (s: string) => (s.trim() === '' ? null : Number(s))

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-white/70">
          <span>Add to</span>
          <select value={slot} onChange={(e) => setSlot(e.target.value)} className="vip-focus h-11 rounded-xl border border-white/12 bg-[#111a2e] px-3 text-base text-white">
            {slots.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex rounded-xl border border-white/10 p-0.5" role="tablist" aria-label="How to add">
          {(
            [
              ['search', 'Foods & meals'],
              ['quick', 'Quick add'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn('vip-focus h-10 rounded-lg px-3 text-sm font-medium', tab === k ? 'bg-white/10 text-white' : 'text-white/60 hover:text-white')}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {tab === 'search' ? (
        <div className="mt-3">
          <label className="relative block">
            <span className="sr-only">Search foods and meals</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search foods and meals" className={cn(field, 'pl-9')} autoComplete="off" />
          </label>
          {loading && !hits && <p className="mt-3 text-sm text-white/55">Searching…</p>}
          {hits && hits.foods.length === 0 && hits.meals.length === 0 && (
            <p className="mt-3 text-sm text-white/60">{q ? 'Nothing matches. Add it under My foods, or use Quick add.' : 'The food library is empty so far. Add your own under My foods, or use Quick add.'}</p>
          )}
          {hits && (
            <ul className="mt-3 max-h-[26rem] divide-y divide-white/[0.06] overflow-y-auto rounded-xl border border-white/10">
              {hits.meals.map((m) => {
                const on = picked?.kind === 'meal' && picked.id === m.id
                return (
                  <li key={`m-${m.id}`} className="p-3">
                    <button type="button" onClick={() => setPicked(on ? null : { kind: 'meal', id: m.id })} className="vip-focus block w-full rounded-lg text-left" aria-expanded={on}>
                      <span className="flex items-center gap-2 font-medium">
                        {m.name} <span className="rounded-full bg-brand-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-200">Meal</span>
                      </span>
                      <span className="mt-0.5 block text-xs text-white/55">
                        1 serving · <MacroLine m={m.macros} />
                      </span>
                    </button>
                    {on && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <QtyInput value={qty} onChange={setQty} label={m.name} />
                        <button type="button" disabled={busy || qty <= 0} onClick={() => add({ kind: 'meal', mealId: m.id, quantity: qty }, m.name)} className={btnPrimary}>
                          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Add · {fmt(m.macros.kcal * qty)} kcal
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
              {hits.foods.map((f) => {
                const on = picked?.kind === 'food' && picked.id === f.id
                return (
                  <li key={`f-${f.id}`} className="p-3">
                    <button type="button" onClick={() => setPicked(on ? null : { kind: 'food', id: f.id })} className="vip-focus block w-full rounded-lg text-left" aria-expanded={on}>
                      <span className="flex items-center gap-2 font-medium">
                        {f.name}
                        {f.brand && <span className="text-sm font-normal text-white/55">{f.brand}</span>}
                        {f.own && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white/70">Mine</span>}
                      </span>
                      <span className="mt-0.5 block text-xs text-white/55">
                        {fmt(f.servingSize, 1)} {f.servingUnit} · <MacroLine m={f.macros} />
                      </span>
                    </button>
                    {on && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <QtyInput value={qty} onChange={setQty} label={f.name} />
                        <button type="button" disabled={busy || qty <= 0} onClick={() => add({ kind: 'food', foodId: f.id, quantity: qty }, f.name)} className={btnPrimary}>
                          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Add · {fmt(f.macros.kcal * qty)} kcal
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : (
        <form
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault()
            const kcal = num(quick.kcal)
            if (kcal == null || !Number.isFinite(kcal)) return setError('Enter the calories')
            add({ kind: 'quick', name: quick.name || null, kcal, protein: num(quick.protein), carbs: num(quick.carbs), fat: num(quick.fat) }, quick.name || 'quick add').then(() =>
              setQuick({ name: '', kcal: '', protein: '', carbs: '', fat: '' }),
            )
          }}
        >
          <label className="col-span-2 text-xs text-white/60 sm:col-span-5">
            Name (optional)
            <input value={quick.name} onChange={(e) => setQuick({ ...quick, name: e.target.value })} maxLength={160} className={cn(field, 'mt-1')} />
          </label>
          {(
            [
              ['kcal', 'kcal'],
              ['protein', 'Protein g'],
              ['carbs', 'Carbs g'],
              ['fat', 'Fat g'],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className="text-xs text-white/60">
              {l}
              <input type="number" inputMode="decimal" min={0} step="any" value={quick[k]} onChange={(e) => setQuick({ ...quick, [k]: e.target.value })} className={cn(field, 'mt-1 tabular-nums')} required={k === 'kcal'} />
            </label>
          ))}
          <button type="submit" disabled={busy} className={cn(btnPrimary, 'col-span-2 self-end sm:col-span-1')}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Zap className="h-4 w-4" aria-hidden="true" />} Add
          </button>
        </form>
      )}
      <ErrorText>{error}</ErrorText>
      {done && (
        <p role="status" className="mt-2 text-sm text-emerald-300">
          {done}
        </p>
      )}
    </div>
  )
}

// ─── One logged entry ───────────────────────────────────────────────────────

export function EntryRow({ entry, editable }: { entry: { id: string; name: string; quantity: number; unitLabel: string | null; source: string; kcal: number; protein: number; carbs: number; fat: number }; editable: boolean }) {
  const router = useRouter()
  const [qty, setQty] = useState(entry.quantity)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    const r = await api(`/api/vip/nutrition/entries/${entry.id}`, 'PATCH', { quantity: qty, tz: browserTz() })
    setBusy(false)
    if (!r.ok) return setError(r.data.error ?? 'Could not save')
    setEditing(false)
    router.refresh()
  }
  async function remove() {
    setBusy(true)
    const r = await api(`/api/vip/nutrition/entries/${entry.id}`, 'DELETE')
    setBusy(false)
    if (!r.ok) return setError(r.data.error ?? 'Could not delete')
    router.refresh()
  }

  return (
    <li className="py-2.5">
      <div className="flex items-start gap-3">
        <button type="button" disabled={!editable || entry.source === 'QUICK'} onClick={() => setEditing((v) => !v)} className="vip-focus min-w-0 flex-1 rounded-lg text-left disabled:cursor-default">
          <span className="block truncate font-medium">{entry.name}</span>
          <span className="block text-xs text-white/55">
            {entry.source === 'QUICK' ? 'Quick add' : `${fmt(entry.quantity, 2)} × ${entry.unitLabel ?? 'serving'}`} · P {fmt(entry.protein, 1)} · C {fmt(entry.carbs, 1)} · F {fmt(entry.fat, 1)}
          </span>
        </button>
        <span className="shrink-0 pt-0.5 text-sm font-semibold tabular-nums">{fmt(entry.kcal)}</span>
        {editable && (
          <button type="button" onClick={remove} disabled={busy} className="vip-focus -mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white/45 hover:bg-white/[0.06] hover:text-red-300" aria-label={`Remove ${entry.name}`}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {editing && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <QtyInput value={qty} onChange={setQty} label={entry.name} />
          <button type="button" onClick={save} disabled={busy || qty <= 0} className={btnPrimary}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
          </button>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  )
}

// ─── Day controls ───────────────────────────────────────────────────────────

export function CopyYesterday({ date }: { date: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={busy}
        className={btnGhost}
        onClick={async () => {
          setBusy(true)
          setMsg(null)
          const r = await api<{ copied: number }>('/api/vip/nutrition/copy', 'POST', { to: date, tz: browserTz() })
          setBusy(false)
          if (!r.ok) return setMsg(r.data.error ?? 'Could not copy')
          setMsg(r.data.copied ? `Copied ${r.data.copied} item${r.data.copied === 1 ? '' : 's'}` : 'Nothing was logged the day before')
          if (r.data.copied) router.refresh()
        }}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />} Copy previous day
      </button>
      {msg && (
        <span role="status" className="text-sm text-white/65">
          {msg}
        </span>
      )}
    </span>
  )
}

export function TrainingDayToggle({ date, on, auto }: { date: string; on: boolean; auto: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        await api('/api/vip/nutrition/day', 'PUT', { date, trainingDay: !on, tz: browserTz() })
        setBusy(false)
        router.refresh()
      }}
      className={cn('vip-focus inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-medium', on ? 'border-brand-400/50 bg-brand-500/20 text-white' : 'border-white/12 text-white/70 hover:bg-white/[0.05]')}
      title={auto ? 'Set from your workout log; tap to change' : undefined}
    >
      <Dumbbell className="h-4 w-4" aria-hidden="true" /> {on ? 'Training day' : 'Rest day'}
    </button>
  )
}

export function WaterControl({ date, units, waterMl, targetMl }: { date: string; units: Units; waterMl: number | null; targetMl: number | null }) {
  const router = useRouter()
  const [ml, setMl] = useState(waterMl ?? 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const step = units === 'METRIC' ? 250 : toMl(8, 'IMPERIAL')
  const unit = units === 'METRIC' ? 'ml' : 'oz'
  const shown = (v: number) => fmt(fromMl(v, units), 0)

  async function set(next: number) {
    const v = Math.max(0, Math.min(20_000, Math.round(next)))
    setMl(v)
    setBusy(true)
    const r = await api('/api/vip/nutrition/day', 'PUT', { date, waterMl: v, tz: browserTz() })
    setBusy(false)
    if (!r.ok) return setError(r.data.error ?? 'Could not save')
    setError(null)
    router.refresh()
  }

  const f = targetMl ? Math.min(1, ml / targetMl) : 0
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium text-white/80">Water</span>
        <span className="tabular-nums text-white/65">
          {shown(ml)}
          {targetMl ? ` / ${shown(targetMl)}` : ''} {unit}
        </span>
      </div>
      {targetMl ? (
        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/[0.07]" role="progressbar" aria-label="Water" aria-valuemin={0} aria-valuemax={targetMl} aria-valuenow={ml}>
          <div className="h-full rounded-full bg-sky-400/80 transition-[width] duration-500" style={{ width: `${f * 100}%` }} />
        </div>
      ) : null}
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={busy || ml <= 0} onClick={() => set(ml - step)} className={cn(btnGhost, 'px-3')} aria-label={`Remove ${units === 'METRIC' ? '250 ml' : '8 oz'} of water`}>
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" disabled={busy} onClick={() => set(ml + step)} className={cn(btnGhost, 'flex-1')}>
          <Plus className="h-4 w-4" aria-hidden="true" /> {units === 'METRIC' ? '250 ml' : '8 oz'}
        </button>
        <button type="button" disabled={busy} onClick={() => set(ml + step * 2)} className={cn(btnGhost, 'flex-1')}>
          <Plus className="h-4 w-4" aria-hidden="true" /> {units === 'METRIC' ? '500 ml' : '16 oz'}
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

export function DayNotes({ date, notes }: { date: string; notes: string | null }) {
  const [v, setV] = useState(notes ?? '')
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'error'>('idle')
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        setState('busy')
        const r = await api('/api/vip/nutrition/day', 'PUT', { date, notes: v, tz: browserTz() })
        setState(r.ok ? 'saved' : 'error')
      }}
    >
      <label className="block text-sm font-medium text-white/80">
        Notes for the day
        <textarea
          value={v}
          onChange={(e) => {
            setV(e.target.value)
            setState('idle')
          }}
          rows={3}
          maxLength={2000}
          placeholder="Hunger, energy, cravings, eating out…"
          className="vip-focus mt-1.5 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-base text-white placeholder:text-white/40"
        />
      </label>
      <div className="mt-2 flex items-center gap-3">
        <button type="submit" disabled={state === 'busy'} className={btnGhost}>
          {state === 'busy' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save notes
        </button>
        {state === 'saved' && (
          <span role="status" className="text-sm text-emerald-300">
            Saved
          </span>
        )}
        {state === 'error' && (
          <span role="alert" className="text-sm text-red-300">
            Could not save
          </span>
        )}
      </div>
    </form>
  )
}
