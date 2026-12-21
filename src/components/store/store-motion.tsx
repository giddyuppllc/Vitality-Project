'use client'

import { useEffect } from 'react'
import { PointerRuntime } from '@/components/motion/pointer-runtime'

/**
 * The storefront's one motion script (mounted once in the store layout).
 * Everything else is CSS (src/app/(store)/store.css).
 *
 *  - the shared pointer spotlight + tilt on product / category / feature cards;
 *  - the sticky header: publishes its height as --store-header-h (so sticky
 *    sidebars sit under it, whatever the RUO notice wraps to) and flags
 *    `data-scrolled` once the page moves, which deepens its shadow.
 */
const CARD = '.store-scope .card-hover, .store-scope [data-tilt]'

export function StoreMotion() {
  useEffect(() => {
    const header = document.getElementById('store-header')
    if (!header) return
    const root = document.documentElement
    const setH = () => root.style.setProperty('--store-header-h', `${Math.round(header.getBoundingClientRect().height)}px`)
    setH()
    const ro = new ResizeObserver(setH)
    ro.observe(header)
    let scrolled = false
    const onScroll = () => {
      const s = window.scrollY > 8
      if (s !== scrolled) {
        scrolled = s
        header.toggleAttribute('data-scrolled', s)
      }
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      ro.disconnect()
      window.removeEventListener('scroll', onScroll)
      root.style.removeProperty('--store-header-h')
    }
  }, [])
  return <PointerRuntime selector={CARD} tiltClass="store-tilt-on" maxTilt={4} />
}
