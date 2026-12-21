'use client'

import { useEffect, useState, type ComponentType } from 'react'

/**
 * Loads the vein background after the page has painted and gone idle, in its
 * own chunk, so it never competes with the first paint / LCP. It fades in
 * (see `veinsIn` in globals.css), so the late start reads as intentional.
 */
export function VitalityVeinsLazy() {
  const [Veins, setVeins] = useState<ComponentType | null>(null)
  useEffect(() => {
    let cancelled = false
    const load = () => {
      import('./vitality-veins').then((m) => {
        if (!cancelled) setVeins(() => m.VitalityVeins)
      })
    }
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    let idle = 0
    let timer = 0
    if (w.requestIdleCallback) idle = w.requestIdleCallback(load, { timeout: 1500 })
    else timer = window.setTimeout(load, 300)
    return () => {
      cancelled = true
      if (idle && w.cancelIdleCallback) w.cancelIdleCallback(idle)
      if (timer) window.clearTimeout(timer)
    }
  }, [])
  return Veins ? <Veins /> : null
}
