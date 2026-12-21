'use client'

import { useEffect, useRef } from 'react'
import { DURATION, easeOutExpo } from '@/lib/vip/motion'

/**
 * A number that counts up to its value when it comes into view. Shared by the
 * store and the clubhouse (`.motion-count` lives in globals.css).
 *
 * The server HTML already holds the final value (no JS, no motion, a screen
 * reader: all read the real number). The visible digits sit in a grid cell
 * with an invisible copy of the final value, so the width never changes while
 * counting (no layout shift). A number already on screen when the page
 * hydrates "settles" from 60% instead of dropping to 0 — no flash.
 */
export function CountUp({
  value,
  prefix = '',
  suffix = '',
  className,
  durationMs = DURATION.count * 1000,
}: {
  value: number
  prefix?: string
  suffix?: string
  className?: string
  durationMs?: number
}) {
  const live = useRef<HTMLSpanElement>(null)
  const final = `${prefix}${value.toLocaleString('en-US')}${suffix}`

  useEffect(() => {
    const el = live.current
    if (!el || !Number.isFinite(value) || value === 0) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const write = (n: number) => {
      el.textContent = `${prefix}${Math.round(n).toLocaleString('en-US')}${suffix}`
    }
    let raf = 0
    const run = (from: number) => {
      const start = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / durationMs)
        write(from + (value - from) * easeOutExpo(t))
        if (t < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    const r = el.getBoundingClientRect()
    const onScreen = r.top < window.innerHeight && r.bottom > 0
    if (onScreen) {
      write(value * 0.6)
      run(value * 0.6)
      return () => cancelAnimationFrame(raf)
    }
    write(0)
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((x) => x.isIntersecting)) {
          io.disconnect()
          run(0)
        }
      },
      { threshold: 0.6 },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
      write(value)
    }
  }, [value, prefix, suffix, durationMs])

  return (
    <span className={['vip-count motion-count', className].filter(Boolean).join(' ')}>
      <span className="invisible" aria-hidden="true">{final}</span>
      <span ref={live} aria-hidden="true">{final}</span>
      <span className="sr-only">{final}</span>
    </span>
  )
}
