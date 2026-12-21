'use client'

import { PointerRuntime } from '@/components/motion/pointer-runtime'

/**
 * The clubhouse's one global motion script (mounted once in src/app/vip/layout.tsx).
 * Everything else is CSS (src/app/vip/vip.css, "Motion layer"). The pointer
 * spotlight + tilt logic is shared with the store (components/motion).
 */
const CARD = 'a.vip-surface, a.vip-surface-strong, .vip-card, [data-tilt]'

export function MotionRuntime() {
  return <PointerRuntime selector={CARD} tiltClass="vip-tilt-on" />
}
