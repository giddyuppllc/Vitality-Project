'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { Loader2, Plus, Trash2, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import { adminFetch } from '@/lib/admin-fetch'
import { useTierLabels } from '@/components/tier-labels'
import { adminInput } from './admin-vip-ui'

/**
 * Clubhouse admin — nutrition (food library, meal templates, plan templates,
 * members' plans, intake queue, which levels get it). Client components.
 */

const FOODS_API = '/api/admin/vip/nutrition/foods'
const MEALS_API = '/api/admin/vip/nutrition/meals'
const PLANS_API = '/api/admin/vip/nutrition/plans'
const INTAKES_API = '/api/admin/vip/nutrition/intakes'
const SETTINGS_API = '/api/admin/vip/nutrition/settings'

const label = 'block text-sm text-white/60'
const toList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
const n = (s: string) => (s.trim() === '' ? 0 : Number(s))
const optN = (s: string) => (s.trim() === '' ? null : Math.round(Number(s)))
const r1 = (x: number) => Math.round(x * 10) / 10

function useSend() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function send<T = Record<string, unknown>>(url: string, method: string, body: unknown, okText = 'Saved.'): Promise<T | null> {
    setBusy(true)
    setMsg(null)
    const r = await adminFetch<T>(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    setBusy(false)
    if (!r.ok) {
      setMsg({ ok: false, text: r.error })
      return null
    }
    setMsg({ ok: true, text: okText })
    router.refresh()
    return r.data
  }
  return { busy, msg, send, setMsg }
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null
  return (
    <p role="status" className={msg.ok ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>
      {msg.text}
    </p>
  )
}

function Submit({ busy, children, small }: { busy: boolean; children: React.ReactNode; small?: boolean }) {
  return (
    <button type="submit" disabled={busy} className={cn('inline-flex items-center gap-2 rounded-xl bg-brand-500 font-semibold text-white hover:bg-brand-600 disabled:opacity-50', small ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm')}>
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

function Toggle({ open, onClick, label: l }: { open: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
      {open ? 'Close' : l}
    </button>
  )
}

export function DangerButton({ url, body, text, confirmText }: { url: string; body: Record<string, unknown>; text: string; confirmText: string }) {
  const { busy, msg, send } = useSend()
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => confirm(confirmText) && send(url, 'POST', body, 'Done.')}
        className="inline-flex items-center gap-1 rounded-lg bg-red-500/15 px-2.5 py-1 text-xs font-medium text-red-200 hover:bg-red-500/25 disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Trash2 className="h-3 w-3" aria-hidden="true" />} {text}
      </button>
      {msg && !msg.ok && <span className="text-xs text-red-300">{msg.text}</span>}
    </span>
  )
}

// ─── Sub-navigation ─────────────────────────────────────────────────────────

export function NutritionAdminNav() {
  const pathname = usePathname() || ''
  const items = [
    { href: '/admin/vip/nutrition', label: 'Overview', exact: true },
    { href: '/admin/vip/nutrition/intakes', label: 'Intake queue' },
    { href: '/admin/vip/nutrition/foods', label: 'Food library' },
    { href: '/admin/vip/nutrition/meals', label: 'Meal templates' },
    { href: '/admin/vip/nutrition/templates', label: 'Plan templates' },
  ]
  return (
    <nav className="mb-5 flex flex-wrap gap-1.5" aria-label="Nutrition admin">
      {items.map((i) => {
        const on = i.exact ? pathname === i.href : pathname.startsWith(i.href)
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={on ? 'page' : undefined}
            className={cn('rounded-full px-3 py-1.5 text-xs font-medium', on ? 'bg-brand-500/25 text-brand-100 ring-1 ring-inset ring-brand-400/40' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white')}
          >
            {i.label}
          </Link>
        )
      })}
    </nav>
  )
}

// ─── Eligibility ────────────────────────────────────────────────────────────

type Level = 'CLUB' | 'PLUS' | 'PREMIUM'

export function NutritionTiersForm({ tiers }: { tiers: Level[] }) {
  const names = useTierLabels()
  const [on, setOn] = useState<Level[]>(tiers)
  const { busy, msg, send } = useSend()
  return (
    <form
      className="glass space-y-3 rounded-2xl p-5"
      onSubmit={(e) => {
        e.preventDefault()
        send(SETTINGS_API, 'PUT', { tiers: on })
      }}
    >
      <h2 className="font-semibold">Which levels include nutrition</h2>
      <p className="text-sm text-white/50">Members on a ticked level get the plan, intake form and food log. Everyone else sees an upgrade card. Admins always see it.</p>
      <div className="flex flex-wrap gap-4">
        {(['CLUB', 'PLUS', 'PREMIUM'] as const).map((t) => (
          <label key={t} className="flex items-center gap-2 text-sm text-white/80">
            <input type="checkbox" className="accent-brand-500" checked={on.includes(t)} onChange={(e) => setOn(e.target.checked ? [...on, t] : on.filter((x) => x !== t))} />
            {names[t]}
          </label>
        ))}
      </div>
      {on.length === 0 && <p className="text-xs text-amber-300">With nothing ticked, nutrition is closed to every member.</p>}
      <Msg msg={msg} />
      <Submit busy={busy}>Save levels</Submit>
    </form>
  )
}

// ─── Foods ──────────────────────────────────────────────────────────────────

export interface AdminFood {
  id: string
  name: string
  brand: string | null
  servingSize: number
  servingUnit: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  fiber: number | null
  tags: string[]
  published: boolean
}

export function FoodForm({ food }: { food?: AdminFood }) {
  const { busy, msg, send } = useSend()
  const [open, setOpen] = useState(!food)
  const blank = { name: '', brand: '', servingSize: '1', servingUnit: 'serving', kcal: '', protein: '', carbs: '', fat: '', fiber: '', tags: '', published: true }
  const init = food
    ? { name: food.name, brand: food.brand ?? '', servingSize: String(food.servingSize), servingUnit: food.servingUnit, kcal: String(food.kcal), protein: String(food.protein), carbs: String(food.carbs), fat: String(food.fat), fiber: food.fiber == null ? '' : String(food.fiber), tags: food.tags.join(', '), published: food.published }
    : blank
  const [v, setV] = useState(init)
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value })
  const implied = Math.round(n(v.protein) * 4 + n(v.carbs) * 4 + n(v.fat) * 9)

  if (!open) return <Toggle open={false} onClick={() => setOpen(true)} label="Edit" />
  return (
    <form
      className={cn('space-y-3', food ? 'mt-3 w-full rounded-xl border border-white/10 p-4' : 'glass rounded-2xl p-5')}
      onSubmit={async (e) => {
        e.preventDefault()
        const ok = await send(
          FOODS_API,
          'POST',
          {
            op: 'food.upsert',
            id: food?.id,
            name: v.name,
            brand: v.brand || null,
            servingSize: n(v.servingSize) || 1,
            servingUnit: v.servingUnit || 'serving',
            kcal: n(v.kcal),
            protein: n(v.protein),
            carbs: n(v.carbs),
            fat: n(v.fat),
            fiber: v.fiber.trim() === '' ? null : n(v.fiber),
            tags: toList(v.tags),
            published: v.published,
          },
          food ? 'Saved.' : 'Food added.',
        )
        if (ok && !food) setV(blank)
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{food ? 'Edit food' : 'New food'}</h2>
        {food && <Toggle open onClick={() => setOpen(false)} label="Edit" />}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className={cn(label, 'sm:col-span-2')}>
          Name
          <input className={`${adminInput} mt-1`} value={v.name} onChange={set('name')} required maxLength={160} />
        </label>
        <label className={cn(label, 'sm:col-span-2')}>
          Brand (optional)
          <input className={`${adminInput} mt-1`} value={v.brand} onChange={set('brand')} maxLength={120} />
        </label>
        <label className={label}>
          Serving size
          <input className={`${adminInput} mt-1`} type="number" step="any" min={0} value={v.servingSize} onChange={set('servingSize')} required />
        </label>
        <label className={label}>
          Unit
          <input className={`${adminInput} mt-1`} value={v.servingUnit} onChange={set('servingUnit')} required maxLength={40} placeholder="g, cup, scoop" />
        </label>
        <label className={label}>
          kcal per serving
          <input className={`${adminInput} mt-1`} type="number" step="any" min={0} value={v.kcal} onChange={set('kcal')} required />
        </label>
        <label className={label}>
          Fiber g (optional)
          <input className={`${adminInput} mt-1`} type="number" step="any" min={0} value={v.fiber} onChange={set('fiber')} />
        </label>
        <label className={label}>
          Protein g
          <input className={`${adminInput} mt-1`} type="number" step="any" min={0} value={v.protein} onChange={set('protein')} />
        </label>
        <label className={label}>
          Carbs g
          <input className={`${adminInput} mt-1`} type="number" step="any" min={0} value={v.carbs} onChange={set('carbs')} />
        </label>
        <label className={label}>
          Fat g
          <input className={`${adminInput} mt-1`} type="number" step="any" min={0} value={v.fat} onChange={set('fat')} />
        </label>
        <label className={label}>
          Tags (comma-separated)
          <input className={`${adminInput} mt-1`} value={v.tags} onChange={set('tags')} placeholder="breakfast, high-protein" />
        </label>
      </div>
      {implied > 0 && Math.abs(implied - n(v.kcal)) > Math.max(20, n(v.kcal) * 0.15) && (
        <p className="text-xs text-amber-300">The macros add up to about {implied} kcal (4/4/9) — check the label.</p>
      )}
      <label className="flex items-center gap-2 text-sm text-white/70">
        <input type="checkbox" checked={v.published} onChange={(e) => setV({ ...v, published: e.target.checked })} className="accent-brand-500" />
        Published (members can find and log it)
      </label>
      <Msg msg={msg} />
      <Submit busy={busy}>{food ? 'Save food' : 'Add food'}</Submit>
    </form>
  )
}

export function FoodImport() {
  const { busy, msg, send, setMsg } = useSend()
  const [csv, setCsv] = useState('')
  const [errors, setErrors] = useState<{ line: number; error: string }[]>([])
  return (
    <form
      className="glass space-y-3 rounded-2xl p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        setErrors([])
        const r = await send<{ created: number; updated: number; errors: { line: number; error: string }[] }>(FOODS_API, 'POST', { op: 'food.import', csv }, 'Imported.')
        if (r) {
          setMsg({ ok: true, text: `${r.created} added, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} rows skipped` : ''}.` })
          setErrors(r.errors)
          if (!r.errors.length) setCsv('')
        }
      }}
    >
      <h2 className="font-semibold">Import from CSV</h2>
      <p className="text-sm text-white/50">
        Header row with <code>name, brand, servingSize, servingUnit, kcal, protein, carbs, fat, fiber, tags</code> (tags separated by <code>|</code>). A food with the same name and brand is updated.
      </p>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10">
        <Upload className="h-4 w-4" aria-hidden="true" /> Choose a .csv file
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (f) setCsv(await f.text())
          }}
        />
      </label>
      <textarea className={`${adminInput} font-mono`} rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="Or paste the CSV here" aria-label="CSV text" />
      <Msg msg={msg} />
      {errors.length > 0 && (
        <ul className="max-h-40 overflow-y-auto text-xs text-amber-300">
          {errors.map((er, i) => (
            <li key={i}>
              Line {er.line}: {er.error}
            </li>
          ))}
        </ul>
      )}
      <Submit busy={busy}>Import</Submit>
    </form>
  )
}

// ─── Meal templates ─────────────────────────────────────────────────────────

export interface FoodOption {
  id: string
  name: string
  brand: string | null
  servingSize: number
  servingUnit: string
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export interface AdminMeal {
  id: string
  name: string
  description: string | null
  tags: string[]
  published: boolean
  sortOrder: number
  items: { foodId: string; quantity: number }[]
}

export function MealForm({ meal, foods }: { meal?: AdminMeal; foods: FoodOption[] }) {
  const { busy, msg, send } = useSend()
  const [open, setOpen] = useState(!meal)
  const [name, setName] = useState(meal?.name ?? '')
  const [description, setDescription] = useState(meal?.description ?? '')
  const [tags, setTags] = useState(meal?.tags.join(', ') ?? '')
  const [published, setPublished] = useState(meal?.published ?? true)
  const [sortOrder, setSortOrder] = useState(String(meal?.sortOrder ?? 0))
  const [items, setItems] = useState<{ foodId: string; quantity: string }[]>(meal?.items.map((i) => ({ foodId: i.foodId, quantity: String(i.quantity) })) ?? [])
  const byId = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods])
  const totals = items.reduce(
    (a, i) => {
      const f = byId.get(i.foodId)
      const q = n(i.quantity)
      return f ? { kcal: a.kcal + f.kcal * q, protein: a.protein + f.protein * q, carbs: a.carbs + f.carbs * q, fat: a.fat + f.fat * q } : a
    },
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  )

  if (!open) return <Toggle open={false} onClick={() => setOpen(true)} label="Edit" />
  return (
    <form
      className={cn('space-y-3', meal ? 'mt-3 w-full rounded-xl border border-white/10 p-4' : 'glass rounded-2xl p-5')}
      onSubmit={async (e) => {
        e.preventDefault()
        const ok = await send(
          MEALS_API,
          'POST',
          { op: 'meal.upsert', id: meal?.id, name, description: description || null, tags: toList(tags), published, sortOrder: Math.round(n(sortOrder)), items: items.filter((i) => i.foodId && n(i.quantity) > 0).map((i) => ({ foodId: i.foodId, quantity: n(i.quantity) })) },
          meal ? 'Saved.' : 'Meal template added.',
        )
        if (ok && !meal) {
          setName('')
          setDescription('')
          setTags('')
          setItems([])
        }
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{meal ? 'Edit meal template' : 'New meal template'}</h2>
        {meal && <Toggle open onClick={() => setOpen(false)} label="Edit" />}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem]">
        <label className={label}>
          Name
          <input className={`${adminInput} mt-1`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={160} />
        </label>
        <label className={label}>
          Tags (comma-separated)
          <input className={`${adminInput} mt-1`} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="breakfast, high-protein" />
        </label>
        <label className={label}>
          Sort order
          <input className={`${adminInput} mt-1`} type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </label>
      </div>
      <label className={label}>
        Description / method (optional)
        <textarea className={`${adminInput} mt-1`} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} />
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm text-white/60">Foods (servings of each)</legend>
        {foods.length === 0 && <p className="text-xs text-white/45">Add foods to the library first.</p>}
        {items.map((it, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select className={`${adminInput} max-w-xs`} value={it.foodId} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, foodId: e.target.value } : x)))} aria-label="Food">
              <option value="">Choose a food…</option>
              {foods.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                  {f.brand ? ` (${f.brand})` : ''} — {f.servingSize} {f.servingUnit}
                </option>
              ))}
            </select>
            <input className={`${adminInput} w-24`} type="number" step="any" min={0} value={it.quantity} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} aria-label="Servings" />
            <span className="text-xs text-white/50">servings</span>
            <button type="button" onClick={() => setItems(items.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-red-300" aria-label="Remove food">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setItems([...items, { foodId: '', quantity: '1' }])} className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
          <Plus className="h-3 w-3" aria-hidden="true" /> Add a food
        </button>
      </fieldset>
      <p className="text-sm tabular-nums text-white/70">
        Per serving: {Math.round(totals.kcal)} kcal · P {r1(totals.protein)} g · C {r1(totals.carbs)} g · F {r1(totals.fat)} g
      </p>
      <label className="flex items-center gap-2 text-sm text-white/70">
        <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} className="accent-brand-500" />
        Published (members can find and log it)
      </label>
      <Msg msg={msg} />
      <Submit busy={busy}>{meal ? 'Save meal' : 'Add meal'}</Submit>
    </form>
  )
}

// ─── Plan editor (templates + members' new versions) ───────────────────────

export interface PlanValues {
  title: string
  startDate: string | null
  kcal: number
  protein: number
  carbs: number
  fat: number
  waterMl: number | null
  trainingTargets: boolean
  trainingKcal: number | null
  trainingProtein: number | null
  trainingCarbs: number | null
  trainingFat: number | null
  meals: { name: string; time?: string | null; notes?: string | null; items: { kind: 'food' | 'meal'; id: string; name: string; quantity: number }[] }[]
  coachNotes: string | null
}

export interface PickOption {
  kind: 'food' | 'meal'
  id: string
  name: string
}

const s = (x: number | null | undefined) => (x == null ? '' : String(x))

export function PlanEditor({
  mode,
  initial,
  templateId,
  userId,
  options,
  startOpen,
}: {
  mode: 'template' | 'member'
  initial?: PlanValues
  templateId?: string
  userId?: string
  options: PickOption[]
  startOpen?: boolean
}) {
  const { busy, msg, send } = useSend()
  const [open, setOpen] = useState(startOpen ?? !initial)
  const [v, setV] = useState({
    title: initial?.title ?? '',
    startDate: initial?.startDate ?? '',
    kcal: s(initial?.kcal),
    protein: s(initial?.protein),
    carbs: s(initial?.carbs),
    fat: s(initial?.fat),
    waterMl: s(initial?.waterMl),
    trainingTargets: initial?.trainingTargets ?? false,
    trainingKcal: s(initial?.trainingKcal),
    trainingProtein: s(initial?.trainingProtein),
    trainingCarbs: s(initial?.trainingCarbs),
    trainingFat: s(initial?.trainingFat),
    coachNotes: initial?.coachNotes ?? '',
  })
  const [meals, setMeals] = useState<PlanValues['meals']>(initial?.meals ?? [])
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value })
  const implied = Math.round(n(v.protein) * 4 + n(v.carbs) * 4 + n(v.fat) * 9)
  const byKey = useMemo(() => new Map(options.map((o) => [`${o.kind}:${o.id}`, o])), [options])
  const updMeal = (i: number, patch: Partial<PlanValues['meals'][number]>) => setMeals(meals.map((m, j) => (j === i ? { ...m, ...patch } : m)))

  if (!open) return <Toggle open={false} onClick={() => setOpen(true)} label={mode === 'member' ? 'Adjust plan (new version)' : 'Edit'} />
  return (
    <form
      className="glass space-y-4 rounded-2xl p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        const plan = {
          title: v.title,
          startDate: mode === 'member' && v.startDate ? v.startDate : null,
          kcal: Math.round(n(v.kcal)),
          protein: Math.round(n(v.protein)),
          carbs: Math.round(n(v.carbs)),
          fat: Math.round(n(v.fat)),
          waterMl: optN(v.waterMl),
          trainingTargets: v.trainingTargets,
          trainingKcal: optN(v.trainingKcal),
          trainingProtein: optN(v.trainingProtein),
          trainingCarbs: optN(v.trainingCarbs),
          trainingFat: optN(v.trainingFat),
          meals: meals.map((m) => ({ ...m, items: m.items.filter((i) => i.id && i.quantity > 0) })),
          coachNotes: v.coachNotes || null,
        }
        const body = mode === 'member' ? { op: 'plan.create', userId, plan } : { op: 'template.upsert', id: templateId, plan }
        const ok = await send(PLANS_API, 'POST', body, mode === 'member' ? 'New version saved and active.' : 'Template saved.')
        if (ok && mode === 'template' && !templateId) {
          setV({ ...v, title: '' })
          setMeals([])
        }
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{mode === 'member' ? (initial ? 'Adjust plan — saves a new version' : 'Build a plan') : templateId ? 'Edit plan template' : 'New plan template'}</h2>
        {initial && <Toggle open onClick={() => setOpen(false)} label="Edit" />}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <label className={label}>
          Title
          <input className={`${adminInput} mt-1`} value={v.title} onChange={set('title')} required maxLength={160} />
        </label>
        {mode === 'member' && (
          <label className={label}>
            Start date (optional)
            <input className={`${adminInput} mt-1`} type="date" value={v.startDate} onChange={set('startDate')} />
          </label>
        )}
      </div>
      <fieldset>
        <legend className="mb-1 text-sm text-white/70">{v.trainingTargets ? 'Rest-day targets' : 'Daily targets'}</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(
            [
              ['kcal', 'kcal'],
              ['protein', 'Protein g'],
              ['carbs', 'Carbs g'],
              ['fat', 'Fat g'],
              ['waterMl', 'Water ml (optional)'],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className={label}>
              {l}
              <input className={`${adminInput} mt-1`} type="number" min={0} step={1} value={v[k]} onChange={set(k)} required={k !== 'waterMl'} />
            </label>
          ))}
        </div>
        {implied > 0 && Math.abs(implied - n(v.kcal)) > Math.max(50, n(v.kcal) * 0.08) && <p className="mt-1 text-xs text-amber-300">The macros add up to {implied} kcal (4/4/9).</p>}
      </fieldset>
      <label className="flex items-center gap-2 text-sm text-white/70">
        <input type="checkbox" checked={v.trainingTargets} onChange={(e) => setV({ ...v, trainingTargets: e.target.checked })} className="accent-brand-500" />
        Separate targets for training days (blank = same as rest day)
      </label>
      {v.trainingTargets && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ['trainingKcal', 'Training kcal'],
              ['trainingProtein', 'Training protein g'],
              ['trainingCarbs', 'Training carbs g'],
              ['trainingFat', 'Training fat g'],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className={label}>
              {l}
              <input className={`${adminInput} mt-1`} type="number" min={0} step={1} value={v[k]} onChange={set(k)} />
            </label>
          ))}
        </div>
      )}

      <fieldset className="space-y-3">
        <legend className="text-sm text-white/70">Meal structure</legend>
        {meals.map((m, i) => (
          <div key={i} className="space-y-2 rounded-xl border border-white/10 p-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
              <input className={adminInput} value={m.name} onChange={(e) => updMeal(i, { name: e.target.value })} placeholder="Meal name (Breakfast, Pre-workout…)" required maxLength={80} aria-label="Meal name" />
              <input className={adminInput} value={m.time ?? ''} onChange={(e) => updMeal(i, { time: e.target.value })} placeholder="Time (optional)" maxLength={40} aria-label="Time" />
              <button type="button" onClick={() => setMeals(meals.filter((_, j) => j !== i))} className="rounded-lg px-2 text-white/50 hover:bg-white/10 hover:text-red-300" aria-label="Remove meal">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <textarea className={adminInput} rows={2} value={m.notes ?? ''} onChange={(e) => updMeal(i, { notes: e.target.value })} placeholder="Notes for this meal (optional)" maxLength={1000} aria-label="Meal notes" />
            {m.items.map((it, j) => (
              <div key={j} className="flex flex-wrap items-center gap-2">
                <select
                  className={`${adminInput} max-w-sm`}
                  value={it.id ? `${it.kind}:${it.id}` : ''}
                  onChange={(e) => {
                    const o = byKey.get(e.target.value)
                    updMeal(i, { items: m.items.map((x, k) => (k === j ? (o ? { ...x, kind: o.kind, id: o.id, name: o.name } : { ...x, id: '' }) : x)) })
                  }}
                  aria-label="Suggested food or meal"
                >
                  <option value="">Choose…</option>
                  <optgroup label="Meal templates">
                    {options.filter((o) => o.kind === 'meal').map((o) => (
                      <option key={`meal:${o.id}`} value={`meal:${o.id}`}>
                        {o.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Foods">
                    {options.filter((o) => o.kind === 'food').map((o) => (
                      <option key={`food:${o.id}`} value={`food:${o.id}`}>
                        {o.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <input
                  className={`${adminInput} w-24`}
                  type="number"
                  step="any"
                  min={0}
                  value={it.quantity}
                  onChange={(e) => updMeal(i, { items: m.items.map((x, k) => (k === j ? { ...x, quantity: Number(e.target.value) || 0 } : x)) })}
                  aria-label="Servings"
                />
                <span className="text-xs text-white/50">servings</span>
                <button type="button" onClick={() => updMeal(i, { items: m.items.filter((_, k) => k !== j) })} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-red-300" aria-label="Remove suggestion">
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => updMeal(i, { items: [...m.items, { kind: 'meal', id: '', name: '', quantity: 1 }] })} className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10" disabled={options.length === 0}>
              <Plus className="h-3 w-3" aria-hidden="true" /> Suggest a food or meal
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setMeals([...meals, { name: '', time: null, notes: null, items: [] }])} className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
          <Plus className="h-3 w-3" aria-hidden="true" /> Add a meal
        </button>
      </fieldset>

      <label className={label}>
        Coach notes — shown to the member; supports # headings, - lists, **bold**, [link](https://…)
        <textarea className={`${adminInput} mt-1`} rows={6} value={v.coachNotes} onChange={set('coachNotes')} maxLength={20000} />
      </label>
      <p className="text-xs text-white/45">Keep it to general wellness guidance: no medical claims, diagnoses or treatment advice.</p>
      <Msg msg={msg} />
      <Submit busy={busy}>{mode === 'member' ? 'Save as new version' : 'Save template'}</Submit>
    </form>
  )
}

export function CloneTemplateForm({ userId, templates }: { userId: string; templates: { id: string; title: string }[] }) {
  const { busy, msg, send } = useSend()
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? '')
  const [startDate, setStartDate] = useState('')
  if (templates.length === 0) return <p className="text-sm text-white/50">No plan templates yet. Make one under Plan templates to start members from it.</p>
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        send(PLANS_API, 'POST', { op: 'plan.clone', userId, templateId, startDate: startDate || null }, 'Template applied as a new version.')
      }}
    >
      <label className={label}>
        Start from a template
        <select className={`${adminInput} mt-1`} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Start date (optional)
        <input type="date" className={`${adminInput} mt-1`} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </label>
      <Submit busy={busy} small>
        Apply template
      </Submit>
      <Msg msg={msg} />
    </form>
  )
}

export function PlanActionButton({ body, text, confirmText }: { body: Record<string, unknown>; text: string; confirmText?: string }) {
  const { busy, msg, send } = useSend()
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => (!confirmText || confirm(confirmText)) && send(PLANS_API, 'POST', body, 'Done.')}
        className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-xs font-medium text-white/70 hover:bg-white/10 disabled:opacity-50"
      >
        {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />} {text}
      </button>
      {msg && !msg.ok && <span className="text-xs text-red-300">{msg.text}</span>}
    </span>
  )
}

// ─── Intake queue ───────────────────────────────────────────────────────────

export function IntakeControls({ id, status, adminNotes }: { id: string; status: string; adminNotes: string | null }) {
  const { busy, msg, send } = useSend()
  const [st, setSt] = useState(status)
  const [notes, setNotes] = useState(adminNotes ?? '')
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        send(INTAKES_API, 'POST', { op: 'intake.update', id, status: st, adminNotes: notes || null }, st === 'DELIVERED' && status !== 'DELIVERED' ? 'Delivered — the member was told their plan is ready.' : 'Saved.')
      }}
    >
      <label className={label}>
        Status
        <select className={`${adminInput} mt-1`} value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="NEW">New</option>
          <option value="IN_PROGRESS">In progress</option>
          <option value="DELIVERED">Delivered</option>
        </select>
      </label>
      <label className={label}>
        Coach notes (team only)
        <textarea className={`${adminInput} mt-1`} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={10000} />
      </label>
      <Msg msg={msg} />
      <Submit busy={busy} small>
        Save
      </Submit>
    </form>
  )
}
