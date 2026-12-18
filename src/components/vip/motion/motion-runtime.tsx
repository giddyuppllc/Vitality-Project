'use client'

import { useEffect } from 'react'

/**
 * The clubhouse's one global motion script (mounted once in src/app/vip/layout.tsx).
 * Everything else is CSS (src/app/vip/vip.css, "Motion layer").
 *
 * It does two things, both pointer-driven, so CSS cannot do them alone:
 *  - spotlight: writes the pointer position into --mx / --my on the hovered
 *    card, which the hover style turns into a soft accent light under the cursor;
 *  - tilt: on cards big enough to read as objects, a subtle 3D tilt toward the
 *    pointer (--rx / --ry) and a counter-pan of the card's picture (--px / --py).
 *
 * One passive pointermove listener on the document, coalesced to one write per
 * frame. Fine pointers only (no tilt on touch), and nothing at all when the
 * member asks for reduced motion. Renders nothing.
 */
const CARD = 'a.vip-surface, a.vip-surface-strong, .vip-card, [data-tilt]'
const MAX_TILT = 5 // degrees

export function MotionRuntime() {
  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let current: HTMLElement | null = null
    let frame = 0
    let last: PointerEvent | null = null

    const reset = (el: HTMLElement) => {
      el.classList.remove('vip-tilt-on')
      el.style.removeProperty('--rx')
      el.style.removeProperty('--ry')
      el.style.removeProperty('--px')
      el.style.removeProperty('--py')
    }

    const apply = () => {
      frame = 0
      const e = last
      if (!e) return
      const target = e.target instanceof Element ? (e.target.closest(CARD) as HTMLElement | null) : null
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
      const tiltable = target.hasAttribute('data-tilt') || (r.height >= 120 && r.width <= 640 && r.width / r.height < 3.2)
      if (!tiltable || reduced.matches) return
      const k = target.dataset.tilt ? Number(target.dataset.tilt) || 1 : 1
      target.style.setProperty('--rx', `${((0.5 - y) * MAX_TILT * k).toFixed(2)}deg`)
      target.style.setProperty('--ry', `${((x - 0.5) * MAX_TILT * k).toFixed(2)}deg`)
      target.style.setProperty('--px', (x - 0.5).toFixed(3))
      target.style.setProperty('--py', (y - 0.5).toFixed(3))
      target.classList.add('vip-tilt-on')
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
  }, [])
  return null
}
