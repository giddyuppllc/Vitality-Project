'use client'

import { useEffect } from 'react'

/**
 * Shared pointer runtime (store + clubhouse). Renders nothing.
 *
 *  - spotlight: writes the pointer position into --mx / --my on the hovered
 *    card, which the hover style turns into a soft light under the cursor;
 *  - tilt: on cards big enough to read as objects, a subtle 3D tilt toward the
 *    pointer (--rx / --ry) plus a counter-pan of the card's picture (--px / --py),
 *    switched on with `tiltClass`.
 *
 * One passive pointermove listener on the document, coalesced to one write per
 * frame. Fine pointers only (no tilt on touch), and no tilt at all when the
 * visitor asks for reduced motion.
 */
export function PointerRuntime({
  selector,
  tiltClass,
  maxTilt = 5,
}: {
  /** Elements that get the spotlight (and tilt when they qualify). */
  selector: string
  /** Class added while an element is tilted. */
  tiltClass: string
  /** Degrees. */
  maxTilt?: number
}) {
  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let current: HTMLElement | null = null
    let frame = 0
    let last: PointerEvent | null = null

    const reset = (el: HTMLElement) => {
      el.classList.remove(tiltClass)
      el.style.removeProperty('--rx')
      el.style.removeProperty('--ry')
      el.style.removeProperty('--px')
      el.style.removeProperty('--py')
    }

    const apply = () => {
      frame = 0
      const e = last
      if (!e) return
      const target = e.target instanceof Element ? (e.target.closest(selector) as HTMLElement | null) : null
      if (current && current !== target) reset(current)
      current = target
      if (!target) return
      const r = target.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width
      const y = (e.clientY - r.top) / r.height
      target.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`)
      target.style.setProperty('--my', `${(y * 100).toFixed(1)}%`)
      // Tilt only objects (cards), not wide rows or banners: a 3D tilt on a
      // full-width strip reads as wobble, not depth.
      const tiltable =
        target.dataset.tilt !== 'off' &&
        (target.hasAttribute('data-tilt') || (r.height >= 120 && r.width <= 640 && r.width / r.height < 3.2))
      if (!tiltable || reduced.matches) return
      const k = target.dataset.tilt ? Number(target.dataset.tilt) || 1 : 1
      target.style.setProperty('--rx', `${((0.5 - y) * maxTilt * k).toFixed(2)}deg`)
      target.style.setProperty('--ry', `${((x - 0.5) * maxTilt * k).toFixed(2)}deg`)
      target.style.setProperty('--px', (x - 0.5).toFixed(3))
      target.style.setProperty('--py', (y - 0.5).toFixed(3))
      target.classList.add(tiltClass)
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return
      last = e
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const onLeave = () => {
      if (current) reset(current)
      current = null
    }

    let on = false
    const sync = () => {
      const want = fine.matches
      if (want === on) return
      on = want
      if (want) {
        document.addEventListener('pointermove', onMove, { passive: true })
        document.addEventListener('pointerleave', onLeave)
        window.addEventListener('blur', onLeave)
      } else {
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerleave', onLeave)
        window.removeEventListener('blur', onLeave)
        onLeave()
      }
    }
    sync()
    fine.addEventListener('change', sync)
    reduced.addEventListener('change', onLeave)
    return () => {
      fine.removeEventListener('change', sync)
      reduced.removeEventListener('change', onLeave)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('blur', onLeave)
      if (frame) cancelAnimationFrame(frame)
      onLeave()
    }
  }, [selector, tiltClass, maxTilt])
  return null
}
