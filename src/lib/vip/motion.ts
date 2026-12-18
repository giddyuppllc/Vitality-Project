import type { CSSProperties } from 'react'

/**
 * The clubhouse motion system — ONE place for durations, easings, accent
 * colours and the shared Framer Motion (`motion` package) variants.
 *
 * Three layers use it:
 *  1. CSS (src/app/vip/vip.css, "Motion layer"): hover / press / glow / sheen,
 *     scroll-driven reveals and banner parallax. Zero JS; the CSS custom
 *     properties there mirror DURATION / EASE_CSS below.
 *  2. A tiny runtime (components/vip/motion/motion-runtime.tsx): pointer tilt
 *     and spotlight on cards, nothing else.
 *  3. Framer Motion, only where scroll has to drive a stage (the landing's
 *     sticky feature stage) — loaded with LazyMotion so it stays small.
 *
 * Every effect has a reduced-motion fallback that carries the same content:
 * CSS under `prefers-reduced-motion: reduce`, JS via `useReducedMotion`.
 */

/** Seconds (Framer Motion) — CSS uses the same values in ms. */
export const DURATION = {
  tap: 0.12,
  fast: 0.18,
  base: 0.32,
  slow: 0.6,
  reveal: 0.7,
  count: 1.1,
} as const

/** Cubic-bezier curves. `out` for entrances, `spring` for pops, `inOut` for crossfades. */
export const EASE = {
  out: [0.16, 1, 0.3, 1] as const,
  inOut: [0.65, 0, 0.35, 1] as const,
  spring: [0.34, 1.56, 0.64, 1] as const,
}

export const EASE_CSS = {
  out: 'cubic-bezier(0.16, 1, 0.3, 1)',
  inOut: 'cubic-bezier(0.65, 0, 0.35, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
} as const

/**
 * Accent colours, all drawn from the clubhouse theme (vip.css): champagne
 * gold, vital blue, mint, and a pale lavender-blue used sparingly for live
 * moments. Each section / category gets its own, so colour moves as you go.
 */
export const ACCENTS = {
  gold: { hex: '#d4b26a', rgb: '212 178 106', soft: '#ead7a8' },
  blue: { hex: '#4aa3f7', rgb: '74 163 247', soft: '#b6dbff' },
  mint: { hex: '#6ee7b7', rgb: '110 231 183', soft: '#c9f5e3' },
  lavender: { hex: '#a9b4f5', rgb: '169 180 245', soft: '#dde1fc' },
} as const

export type Accent = keyof typeof ACCENTS
export const ACCENT_ORDER: Accent[] = ['blue', 'gold', 'mint', 'lavender']

/** Clubhouse areas → their accent (cards, headers and glows inside them). */
export const SECTION_ACCENT: Record<string, Accent> = {
  community: 'blue',
  academy: 'gold',
  training: 'mint',
  rewards: 'gold',
  live: 'lavender',
  events: 'lavender',
  library: 'blue',
  members: 'blue',
  messages: 'blue',
  fitness: 'mint',
  profile: 'lavender',
  settings: 'blue',
  notifications: 'lavender',
}

/** The nth accent in rotation (lists of categories, tiles, pillars). */
export function accentAt(i: number): Accent {
  return ACCENT_ORDER[((i % ACCENT_ORDER.length) + ACCENT_ORDER.length) % ACCENT_ORDER.length]
}

/** A stable accent for any string key (so the same item always glows the same colour). */
export function accentFor(key: string): Accent {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return accentAt(Math.abs(h))
}

/**
 * Inline style that sets the accent CSS variables every motion class reads
 * (`--vip-accent`, `--vip-accent-rgb`, `--vip-accent-soft`). Apply to a card,
 * a section or a page; children inherit it.
 */
export function accentStyle(accent: Accent, extra?: CSSProperties): CSSProperties {
  const a = ACCENTS[accent]
  return {
    ['--vip-accent' as string]: a.hex,
    ['--vip-accent-rgb' as string]: a.rgb,
    ['--vip-accent-soft' as string]: a.soft,
    ...extra,
  }
}

/** Accent for a clubhouse path (used by the page wrapper so every page has its own colour). */
export function accentForPath(pathname: string): Accent {
  const seg = pathname.split('/').filter(Boolean)[0] ?? ''
  const map: Record<string, Accent> = {
    dashboard: 'gold',
    feed: 'blue',
    posts: 'blue',
    tags: 'blue',
    saved: 'blue',
    discover: 'lavender',
    members: 'blue',
    messages: 'lavender',
    events: 'lavender',
    classroom: 'gold',
    library: 'blue',
    fitness: 'mint',
    rewards: 'gold',
    profile: 'lavender',
    notifications: 'lavender',
    notices: 'gold',
    settings: 'blue',
    welcome: 'gold',
  }
  return map[seg] ?? accentFor(seg || 'home')
}

// ── Framer Motion variants (shared) ─────────────────────────────────────────

export const fadeUp = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: DURATION.reveal, ease: EASE.out } },
}

export const stagger = (step = 0.06, delay = 0) => ({
  hidden: {},
  show: { transition: { staggerChildren: step, delayChildren: delay } },
})

export const pop = {
  hidden: { opacity: 0, scale: 0.92 },
  show: { opacity: 1, scale: 1, transition: { duration: DURATION.base, ease: EASE.spring } },
}

/** Count-up easing (easeOutExpo): fast start, soft landing. */
export function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)
}
