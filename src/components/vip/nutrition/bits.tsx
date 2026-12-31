import Link from 'next/link'
import { Lock, Salad } from 'lucide-react'
import type { MembershipTier } from '@prisma/client'
import { GLOBAL_LINKS } from '@/lib/vip/links'
import { TierName } from '@/components/tier-labels'
import { TierBadge } from '@/components/vip/ui'
import { cn } from '@/lib/utils'

/** Server-safe pieces for the nutrition pages. */

export const NUTRITION_WELLNESS_NOTE =
  'Nutrition plans and targets here are general wellness coaching, not medical or dietary advice, and are not meant to diagnose, treat or manage any condition. If you have a medical condition, food allergy or take medication, check with a qualified health professional before changing how you eat.'

export function NutritionNote() {
  return <p className="mt-8 text-xs leading-relaxed text-white/45">{NUTRITION_WELLNESS_NOTE}</p>
}

const SUB = [
  { href: '/nutrition', label: 'Today', exact: true },
  { href: '/nutrition/plan', label: 'My plan' },
  { href: '/nutrition/foods', label: 'My foods' },
  { href: '/nutrition/intake', label: 'Intake' },
]

export function NutritionSubNav({ current }: { current: string }) {
  return (
    <nav aria-label="Nutrition" className="mb-4 flex flex-wrap gap-1.5">
      {SUB.map((s) => {
        const on = s.exact ? current === s.href : current.startsWith(s.href)
        return (
          <Link
            key={s.href}
            href={s.href}
            aria-current={on ? 'page' : undefined}
            className={cn('vip-focus inline-flex h-9 items-center rounded-xl px-3 text-sm font-medium', on ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/[0.05] hover:text-white')}
          >
            {s.label}
          </Link>
        )
      })}
    </nav>
  )
}

/** Shown to members whose level doesn't include nutrition coaching. */
export function NutritionUpgradeCard({ lowest }: { lowest: MembershipTier | null }) {
  return (
    <section className="vip-surface-strong p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-500/20 text-brand-200">
          <Salad className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="vip-kicker flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Members&apos; nutrition coaching
          </p>
          <h2 className="mt-1 text-xl font-semibold">Custom nutrition planning and tracking</h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/70">
            A plan built around your goals, schedule and food preferences, daily targets for energy and macros, and a quick food log that shows how each day is going.
          </p>
          {lowest ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <TierBadge tier={lowest} />
              <span className="text-sm text-white/70">
                Included with <TierName tier={lowest} />
                {lowest !== 'PREMIUM' ? ' and up' : ''}.
              </span>
              <a href={GLOBAL_LINKS.manageMembership()} className="vip-focus inline-flex min-h-11 items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">
                See membership levels
              </a>
            </div>
          ) : (
            <p className="mt-4 text-sm text-white/60">Nutrition coaching isn&apos;t open to any membership level right now.</p>
          )}
        </div>
      </div>
    </section>
  )
}

/** A ring for energy: share of target, overflow shown in amber. */
export function EnergyRing({ value, target, size = 148 }: { value: number; target: number | null; size?: number }) {
  const r = size / 2 - 10
  const c = 2 * Math.PI * r
  const f = target && target > 0 ? value / target : 0
  const over = f > 1.1
  const shown = Math.min(1, f)
  const left = target ? Math.round(target - value) : null
  return (
    <figure className="relative m-0 grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={target ? `${Math.round(value)} of ${target} kcal` : `${Math.round(value)} kcal logged`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="12" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={over ? '#e0a64a' : 'url(#vip-nut-ring)'}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${c * shown} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <defs>
          <linearGradient id="vip-nut-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6aa8ff" />
            <stop offset="100%" stopColor="#d4b26a" />
          </linearGradient>
        </defs>
      </svg>
      <figcaption className="absolute inset-0 grid place-items-center text-center">
        <span>
          <span className="block text-2xl font-bold tabular-nums">{Math.round(value).toLocaleString('en-US')}</span>
          <span className="block text-[11px] uppercase tracking-[0.14em] text-white/55">{target ? `of ${target.toLocaleString('en-US')} kcal` : 'kcal'}</span>
          {left != null && <span className={cn('mt-0.5 block text-xs', left >= 0 ? 'text-white/65' : 'text-amber-300')}>{left >= 0 ? `${left.toLocaleString('en-US')} left` : `${Math.abs(left).toLocaleString('en-US')} over`}</span>}
        </span>
      </figcaption>
    </figure>
  )
}

export function MacroBar({ label, value, target, unit = 'g', tone }: { label: string; value: number; target: number | null; unit?: string; tone: string }) {
  const f = target && target > 0 ? Math.min(1, value / target) : 0
  const pct = target && target > 0 ? Math.round((value / target) * 100) : null
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium text-white/80">{label}</span>
        <span className="tabular-nums text-white/65">
          {Math.round(value)}
          {target ? ` / ${target}` : ''} {unit}
        </span>
      </div>
      <div
        className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/[0.07]"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={target ?? undefined}
        aria-valuenow={Math.round(value)}
        aria-valuetext={pct != null ? `${pct}% of target` : `${Math.round(value)} ${unit}`}
      >
        <div className={cn('h-full rounded-full transition-[width] duration-500', tone)} style={{ width: `${f * 100}%` }} />
      </div>
    </div>
  )
}
