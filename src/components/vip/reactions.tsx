'use client'

import { useEffect, useRef, useState } from 'react'
import { Dumbbell, HandHeart, Heart, Lightbulb, PartyPopper, SmilePlus, type LucideIcon } from 'lucide-react'
import { REACTION_KINDS, REACTION_LABELS, type ReactionCounts, type ReactionKind } from '@/lib/vip/reaction-kinds'
import { cn } from '@/lib/utils'

export const REACTION_ICON: Record<ReactionKind, LucideIcon> = {
  LIKE: Heart,
  CELEBRATE: PartyPopper,
  STRONG: Dumbbell,
  INSIGHTFUL: Lightbulb,
  SUPPORT: HandHeart,
}

const REACTION_HOVER: Record<ReactionKind, string> = {
  LIKE: 'hover:text-rose-300',
  CELEBRATE: 'hover:text-amber-200',
  STRONG: 'hover:text-emerald-300',
  INSIGHTFUL: 'hover:text-yellow-200',
  SUPPORT: 'hover:text-sky-300',
}

/** Each reaction's colour when it is the viewer's. */
export const REACTION_TONE: Record<ReactionKind, string> = {
  LIKE: 'text-rose-300',
  CELEBRATE: 'text-amber-200',
  STRONG: 'text-emerald-300',
  INSIGHTFUL: 'text-yellow-200',
  SUPPORT: 'text-sky-300',
}

const sum = (c: ReactionCounts) => Object.values(c).reduce((s, n) => s + (n ?? 0), 0)

/**
 * The reaction control on posts and comments. A tap likes (or takes the
 * viewer's reaction back); the smile button — or a long press / hover on the
 * main button — opens the picker. One reaction per member per item.
 */
export function ReactionButton({
  target,
  initialKind,
  initialCount,
  initialCounts,
  size = 'md',
}: {
  target: { postId: string } | { commentId: string }
  initialKind: ReactionKind | null
  initialCount: number
  initialCounts?: ReactionCounts
  size?: 'sm' | 'md'
}) {
  const [mine, setMine] = useState<ReactionKind | null>(initialKind)
  const [count, setCount] = useState(initialCount)
  const [counts, setCounts] = useState<ReactionCounts>(initialCounts ?? (initialKind ? { [initialKind]: initialCount } : { LIKE: initialCount }))
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [pops, setPops] = useState(0)
  const wrap = useRef<HTMLSpanElement>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | TouchEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('touchstart', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('touchstart', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  async function react(kind: ReactionKind) {
    if (busy) return
    setOpen(false)
    setBusy(true)
    const prev = { mine, count, counts }
    // optimistic
    const next: ReactionCounts = { ...counts }
    if (mine) next[mine] = Math.max(0, (next[mine] ?? 1) - 1)
    const removing = mine === kind
    if (!removing) {
      next[kind] = (next[kind] ?? 0) + 1
      setPops((n) => n + 1)
    }
    setMine(removing ? null : kind)
    setCounts(next)
    setCount(sum(next))
    try {
      const res = await fetch('/api/vip/reactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...target, kind }),
      })
      if (res.ok) {
        const d = await res.json()
        setMine(d.kind ?? null)
        setCount(d.count)
        setCounts(d.counts ?? {})
      } else {
        setMine(prev.mine)
        setCount(prev.count)
        setCounts(prev.counts)
      }
    } catch {
      setMine(prev.mine)
      setCount(prev.count)
      setCounts(prev.counts)
    } finally {
      setBusy(false)
    }
  }

  const Icon = mine ? REACTION_ICON[mine] : Heart
  const top = REACTION_KINDS.filter((k) => (counts[k] ?? 0) > 0).sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0)).slice(0, 3)
  const iconCls = size === 'sm' ? 'h-3.5 w-3.5' : 'h-[18px] w-[18px]'
  const summary = REACTION_KINDS.filter((k) => (counts[k] ?? 0) > 0)
    .map((k) => `${counts[k]} ${REACTION_LABELS[k].toLowerCase()}`)
    .join(', ')

  return (
    <span
      ref={wrap}
      className="relative inline-flex items-center"
      onMouseEnter={() => {
        hoverTimer.current = setTimeout(() => setOpen(true), 550)
      }}
      onMouseLeave={() => {
        if (hoverTimer.current) clearTimeout(hoverTimer.current)
      }}
    >
      <button
        type="button"
        onClick={() => {
          if (longPressed.current) {
            longPressed.current = false
            return
          }
          react(mine ?? 'LIKE')
        }}
        onTouchStart={() => {
          longPressed.current = false
          pressTimer.current = setTimeout(() => {
            longPressed.current = true
            setOpen(true)
          }, 420)
        }}
        onTouchEnd={() => pressTimer.current && clearTimeout(pressTimer.current)}
        onContextMenu={(e) => {
          if (longPressed.current) e.preventDefault()
        }}
        aria-pressed={!!mine}
        title={summary || undefined}
        className={cn(
          'vip-focus group/like inline-flex items-center gap-1.5 rounded-lg font-medium transition-colors',
          size === 'sm' ? 'px-1.5 py-1 text-xs' : 'px-2.5 py-1.5 text-sm',
          mine ? `${REACTION_TONE[mine]} hover:bg-white/[0.05]` : 'text-white/55 hover:bg-white/[0.05] hover:text-white',
        )}
      >
        <span className="relative inline-grid place-items-center">
          <Icon
            key={`${mine}-${pops}`}
            className={cn(
              iconCls,
              'transition-transform duration-300 group-hover/like:scale-110 motion-reduce:transition-none',
              mine === 'LIKE' && 'fill-current drop-shadow-[0_0_6px_rgba(251,113,133,0.6)]',
              mine && pops > 0 && 'vip-heart-pop',
            )}
            aria-hidden="true"
          />
          {mine === 'LIKE' && pops > 0 && <span key={`b${pops}`} className="vip-burst" aria-hidden="true" />}
        </span>
        <span className="sr-only">{mine ? `${REACTION_LABELS[mine]} (yours), ` : 'Like, '}</span>
        {top.length > 1 && (
          <span className="-mr-0.5 hidden items-center min-[380px]:inline-flex" aria-hidden="true">
            {top
              .filter((k) => k !== mine)
              .slice(0, 2)
              .map((k) => {
                const I = REACTION_ICON[k]
                return <I key={k} className={cn('h-3.5 w-3.5 opacity-80', REACTION_TONE[k])} />
              })}
          </span>
        )}
        <span key={count} className={pops > 0 ? 'vip-swap tabular-nums' : 'tabular-nums'}>{count}</span>
        {summary && <span className="sr-only"> ({summary})</span>}
      </button>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Choose a reaction"
        aria-expanded={open}
        aria-haspopup="true"
        className={cn(
          'vip-focus grid place-items-center rounded-lg text-white/40 hover:bg-white/[0.05] hover:text-white',
          size === 'sm' ? 'h-6 w-6' : 'h-8 w-7',
        )}
      >
        <SmilePlus className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden="true" />
      </button>
      {open && (
        <span
          role="group"
          aria-label="Reactions"
          className="vip-surface-strong vip-swap absolute bottom-full left-0 z-30 mb-2 flex gap-0.5 rounded-full p-1 shadow-xl"
        >
          {REACTION_KINDS.map((k, i) => {
            const I = REACTION_ICON[k]
            const on = mine === k
            return (
              <button
                key={k}
                type="button"
                onClick={() => react(k)}
                aria-pressed={on}
                aria-label={REACTION_LABELS[k]}
                title={REACTION_LABELS[k]}
                style={{ animationDelay: `${i * 35}ms` }}
                className={cn(
                  'vip-focus vip-swap grid h-9 w-9 place-items-center rounded-full transition-transform duration-200 hover:-translate-y-1 hover:scale-125 motion-reduce:transform-none',
                  on ? `bg-white/[0.12] ${REACTION_TONE[k]}` : `text-white/70 hover:bg-white/[0.08] ${REACTION_HOVER[k]}`,
                )}
              >
                <I className={cn('h-5 w-5', on && k === 'LIKE' && 'fill-current')} aria-hidden="true" />
              </button>
            )
          })}
        </span>
      )}
    </span>
  )
}
