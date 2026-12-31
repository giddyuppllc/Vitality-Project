'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { api, browserTz, ErrorText } from '@/components/vip/fitness/actions'
import { btnGhost, btnPrimary } from '@/components/vip/fitness/styles'

const field = 'vip-focus h-11 w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 text-base text-white placeholder:text-white/40'
const area = 'vip-focus w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-base text-white placeholder:text-white/40'
const lbl = 'block text-sm font-medium text-white/80'

// ─── Log a plan suggestion ──────────────────────────────────────────────────

export function LogSuggestion({ kind, id, quantity, slot, date, name }: { kind: 'food' | 'meal'; id: string; quantity: number; slot: string; date: string; name: string }) {
  const router = useRouter()
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={state === 'busy' || state === 'done'}
        onClick={async () => {
          setState('busy')
          const r = await api('/api/vip/nutrition/entries', 'POST', { kind, ...(kind === 'food' ? { foodId: id } : { mealId: id }), quantity, slot, date, tz: browserTz() })
          if (!r.ok) {
            setState('error')
            return setError(r.data.error ?? 'Could not log it')
          }
          setState('done')
          router.refresh()
        }}
        className="vip-focus inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/12 px-2.5 text-xs font-medium text-white/80 hover:bg-white/[0.06] disabled:opacity-60"
        aria-label={`Log ${name} for today`}
      >
        {state === 'busy' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Plus className="h-3.5 w-3.5" aria-hidden="true" />}
        {state === 'done' ? 'Logged' : 'Log today'}
      </button>
      {error && <span className="text-xs text-red-300">{error}</span>}
    </span>
  )
}

// ─── Intake form ────────────────────────────────────────────────────────────

export interface IntakeValues {
  goals: string
  preferences: string | null
  dislikes: string | null
  allergies: string | null
  mealsPerDay: number | null
  schedule: string | null
  notes: string | null
}

export function IntakeForm({ initial }: { initial: IntakeValues | null }) {
  const router = useRouter()
  const [v, setV] = useState({
    goals: initial?.goals ?? '',
    preferences: initial?.preferences ?? '',
    dislikes: initial?.dislikes ?? '',
    allergies: initial?.allergies ?? '',
    mealsPerDay: initial?.mealsPerDay ? String(initial.mealsPerDay) : '',
    schedule: initial?.schedule ?? '',
    notes: initial?.notes ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value })

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        const r = await api('/api/vip/nutrition/intake', 'POST', { ...v, mealsPerDay: v.mealsPerDay ? Number(v.mealsPerDay) : null })
        setBusy(false)
        if (!r.ok) return setError(r.data.error ?? 'Could not send it')
        setDone(true)
        router.refresh()
      }}
    >
      <label className={lbl}>
        What would you like to work toward?
        <textarea required value={v.goals} onChange={set('goals')} rows={4} maxLength={4000} className={cn(area, 'mt-1.5')} placeholder="More energy through the day, eating well around training, building a routine…" />
      </label>
      <label className={lbl}>
        Foods and ways of eating you enjoy
        <textarea value={v.preferences} onChange={set('preferences')} rows={3} maxLength={4000} className={cn(area, 'mt-1.5')} />
      </label>
      <label className={lbl}>
        Foods you&apos;d rather avoid
        <textarea value={v.dislikes} onChange={set('dislikes')} rows={2} maxLength={4000} className={cn(area, 'mt-1.5')} />
      </label>
      <label className={lbl}>
        Food allergies or intolerances
        <textarea value={v.allergies} onChange={set('allergies')} rows={2} maxLength={4000} className={cn(area, 'mt-1.5')} />
        <span className="mt-1 block text-xs font-normal text-white/50">Your coach plans around what you list here. For anything medical, your own health professional has the final say.</span>
      </label>
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <label className={lbl}>
          Meals a day
          <select value={v.mealsPerDay} onChange={set('mealsPerDay')} className={cn(field, 'mt-1.5 bg-[#111a2e]')}>
            <option value="">Not sure</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Your typical day (work, training times, sleep)
          <textarea value={v.schedule} onChange={set('schedule')} rows={3} maxLength={4000} className={cn(area, 'mt-1.5')} />
        </label>
      </div>
      <label className={lbl}>
        Anything else your coach should know
        <textarea value={v.notes} onChange={set('notes')} rows={3} maxLength={4000} className={cn(area, 'mt-1.5')} />
      </label>
      <ErrorText>{error}</ErrorText>
      {done && (
        <p role="status" className="text-sm text-emerald-300">
          Sent. Your coach will build your plan from this.
        </p>
      )}
      <button type="submit" disabled={busy} className={btnPrimary}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {initial ? 'Save my intake' : 'Send to my coach'}
      </button>
    </form>
  )
}

// ─── My foods ───────────────────────────────────────────────────────────────

export interface OwnFood {
  id: string
  name: string
  brand: string | null
  servingSize: number
  servingUnit: string
  macros: { kcal: number; protein: number; carbs: number; fat: number; fiber: number | null }
}

export function OwnFoodForm({ food, onDone }: { food?: OwnFood; onDone?: () => void }) {
  const router = useRouter()
  const blank = { name: '', brand: '', servingSize: '1', servingUnit: 'serving', kcal: '', protein: '', carbs: '', fat: '', fiber: '' }
  const [v, setV] = useState(
    food
      ? {
          name: food.name,
          brand: food.brand ?? '',
          servingSize: String(food.servingSize),
          servingUnit: food.servingUnit,
          kcal: String(food.macros.kcal),
          protein: String(food.macros.protein),
          carbs: String(food.macros.carbs),
          fat: String(food.macros.fat),
          fiber: food.macros.fiber == null ? '' : String(food.macros.fiber),
        }
      : blank,
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const n = (s: string) => (s.trim() === '' ? 0 : Number(s))
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value })

  return (
    <form
      className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        const body = {
          name: v.name,
          brand: v.brand || null,
          servingSize: n(v.servingSize) || 1,
          servingUnit: v.servingUnit || 'serving',
          kcal: n(v.kcal),
          protein: n(v.protein),
          carbs: n(v.carbs),
          fat: n(v.fat),
          fiber: v.fiber.trim() === '' ? null : n(v.fiber),
        }
        const r = food ? await api(`/api/vip/nutrition/foods/${food.id}`, 'PATCH', body) : await api('/api/vip/nutrition/foods', 'POST', body)
        setBusy(false)
        if (!r.ok) return setError(r.data.error ?? 'Could not save')
        if (!food) setV(blank)
        onDone?.()
        router.refresh()
      }}
    >
      <label className={cn(lbl, 'col-span-2')}>
        Name
        <input required value={v.name} onChange={set('name')} maxLength={160} className={cn(field, 'mt-1.5')} />
      </label>
      <label className={cn(lbl, 'col-span-2')}>
        Brand (optional)
        <input value={v.brand} onChange={set('brand')} maxLength={120} className={cn(field, 'mt-1.5')} />
      </label>
      <label className={lbl}>
        Serving size
        <input required type="number" inputMode="decimal" min={0} step="any" value={v.servingSize} onChange={set('servingSize')} className={cn(field, 'mt-1.5')} />
      </label>
      <label className={lbl}>
        Unit
        <input required value={v.servingUnit} onChange={set('servingUnit')} maxLength={40} placeholder="g, cup, slice" className={cn(field, 'mt-1.5')} />
      </label>
      {(
        [
          ['kcal', 'kcal'],
          ['protein', 'Protein g'],
          ['carbs', 'Carbs g'],
          ['fat', 'Fat g'],
          ['fiber', 'Fiber g (optional)'],
        ] as const
      ).map(([k, l]) => (
        <label key={k} className={lbl}>
          {l}
          <input type="number" inputMode="decimal" min={0} step="any" value={v[k]} onChange={set(k)} required={k === 'kcal'} className={cn(field, 'mt-1.5 tabular-nums')} />
        </label>
      ))}
      <div className="col-span-2 flex items-end gap-2 sm:col-span-4">
        <button type="submit" disabled={busy} className={btnPrimary}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {food ? 'Save food' : 'Add food'}
        </button>
        {food && onDone && (
          <button type="button" onClick={onDone} className={btnGhost}>
            Cancel
          </button>
        )}
      </div>
      <div className="col-span-2 sm:col-span-4">
        <ErrorText>{error}</ErrorText>
      </div>
    </form>
  )
}

export function OwnFoodRow({ food }: { food: OwnFood }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {food.name} {food.brand && <span className="text-sm font-normal text-white/55">{food.brand}</span>}
          </p>
          <p className="text-xs tabular-nums text-white/55">
            {food.servingSize} {food.servingUnit} · {food.macros.kcal} kcal · P {food.macros.protein} · C {food.macros.carbs} · F {food.macros.fat}
          </p>
        </div>
        <button type="button" onClick={() => setEditing((x) => !x)} className="vip-focus grid h-10 w-10 place-items-center rounded-lg text-white/60 hover:bg-white/[0.06]" aria-label={`Edit ${food.name}`}>
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!confirm(`Delete ${food.name}? Days you already logged keep it.`)) return
            setBusy(true)
            const r = await api(`/api/vip/nutrition/foods/${food.id}`, 'DELETE')
            setBusy(false)
            if (!r.ok) return setError(r.data.error ?? 'Could not delete')
            router.refresh()
          }}
          className="vip-focus grid h-10 w-10 place-items-center rounded-lg text-white/50 hover:bg-white/[0.06] hover:text-red-300"
          aria-label={`Delete ${food.name}`}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {editing && (
        <div className="mt-3 rounded-xl border border-white/10 p-3">
          <OwnFoodForm food={food} onDone={() => setEditing(false)} />
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  )
}
