'use client'

import { useEffect, useRef } from 'react'

/*
 * VitalityVeins — Cortana neural network, fullscreen, touch-ready
 *
 * Covers entire viewport including behind navbar.
 * Muted but visible at idle. Breathes.
 * Mouse drag / touch scroll → light trail follows.
 * Glass card interaction → sustained heartbeat pulse.
 *
 * ── Performance (same picture, a fraction of the cost) ────────────────────
 * The look — colours, density, breathing, pulse diffusion, heartbeat, glow —
 * is unchanged: the simulation below is the original, step for step. What
 * changed is how it is driven and drawn:
 *  - edges are batched: one path + one stroke per (alpha, width) bucket
 *    instead of ~5,000 separate strokes with a new colour string each, and
 *    every colour string is precomputed (zero per-frame allocations);
 *  - the synapse glow is a pre-rendered sprite drawn with globalAlpha = pulse
 *    (its gradient stops are all linear in the pulse, so this is the same
 *    gradient) instead of a new radial gradient per node per frame;
 *  - backing store capped at DPR 1.5 (1 on touch screens) — the lines are
 *    soft hairlines, so nothing visible is lost;
 *  - the simulation runs on a fixed 60 Hz clock, decoupled from drawing, so
 *    a capped draw rate keeps the same pacing: 30 fps on touch / low-power,
 *    20 fps when nothing but the slow breathing is moving;
 *  - paused while the tab is hidden; one static frame for reduced motion;
 *    resize is debounced.
 * VitalityVeinsLazy (bottom) loads it after first paint so it never delays LCP.
 */

const R = 120, G = 160, B = 255
const SEL = '.glass, .glass-elevated, .card-hover'
const STEP_MS = 1000 / 60
/** Edge alpha quantised to 1/255 (the canvas stores 8-bit colour anyway). */
const A_LEVELS = 154 // 0 … 0.6
/** Edge width quantised to 0.05 css px. */
const W_LEVELS = 17 // 0.2 … 1.0
const SPRITE = 64 // glow sprite radius in sprite pixels

type Rect = { left: number; top: number; right: number; bottom: number }

export function VitalityVeins() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const coarse = window.matchMedia('(pointer: coarse)')
    const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number }
    const lowPower = () =>
      coarse.matches || !!nav.connection?.saveData || (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4

    // ── precomputed styles ──
    const strokeStyles: string[] = []
    for (let a = 0; a < A_LEVELS; a++) strokeStyles.push(`rgba(${R}, ${G}, ${B}, ${a / 255})`)
    const dotStyles: string[] = []
    for (let a = 0; a <= 217; a++) dotStyles.push(`rgba(${R}, ${G}, ${B}, ${a / 255})`) // ≤ 0.85

    // Glow sprite at pulse = 1; drawn with globalAlpha = pulse it reproduces the
    // original per-node gradient (stops p*0.4, p*0.15, p*0.04, 0).
    const sprite = document.createElement('canvas')
    sprite.width = sprite.height = SPRITE * 2
    {
      const s = sprite.getContext('2d')!
      const g = s.createRadialGradient(SPRITE, SPRITE, 0, SPRITE, SPRITE, SPRITE)
      g.addColorStop(0, `rgba(${R}, ${G}, ${B}, 0.4)`)
      g.addColorStop(0.3, `rgba(${R}, ${G}, ${B}, 0.15)`)
      g.addColorStop(0.7, `rgba(${R}, ${G}, ${B}, 0.04)`)
      g.addColorStop(1, `rgba(${R}, ${G}, ${B}, 0)`)
      s.fillStyle = g
      s.beginPath()
      s.arc(SPRITE, SPRITE, SPRITE, 0, Math.PI * 2)
      s.fill()
    }

    // ── state ──
    let vw = 0, vh = 0, dpr = 1
    let nodes = new Float32Array(0)
    let edges = new Uint32Array(0)
    let nodeCount = 0, edgeCount = 0
    let bucketCount = new Int32Array(A_LEVELS * W_LEVELS)
    let bucketStart = new Int32Array(A_LEVELS * W_LEVELS + 1)
    let edgeKey = new Int32Array(0)
    let order = new Uint32Array(0)
    const ptr = { x: -1, y: -1, down: false, movedAt: 0 }
    let activeCard: Element | null = null
    let activeCardTime = 0
    let cardRects: Rect[] = []
    let cardRefresh = -1e9
    let raf = 0
    let lastSim = 0
    let lastDraw = 0
    let simTime = 0
    let running = false

    const isInsideCard = (x: number, y: number): boolean => {
      for (let i = 0; i < cardRects.length; i++) {
        const r = cardRects[i]
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true
      }
      return false
    }
    const distToRect = (x: number, y: number, r: Rect) => {
      const dx = Math.max(r.left - x, 0, x - r.right)
      const dy = Math.max(r.top - y, 0, y - r.bottom)
      return Math.sqrt(dx * dx + dy * dy)
    }

    const buildNetwork = () => {
      const spacing = 28
      const cols = Math.ceil(vw / spacing) + 2
      const rows = Math.ceil(vh / spacing) + 2
      nodeCount = cols * rows
      // 4 floats: x, y, pulse, baseAlpha
      nodes = new Float32Array(nodeCount * 4)
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = (r * cols + c) * 4
          const regionNoise = Math.sin(r * 0.4 + c * 0.6) * Math.cos(r * 0.3 - c * 0.5)
          const jScale = spacing * (0.15 + Math.abs(regionNoise) * 0.25)
          const jx = Math.sin(r * 17.3 + c * 31.7 + regionNoise * 5) * jScale
          const jy = Math.cos(r * 23.1 + c * 13.9 + regionNoise * 3) * jScale
          nodes[i] = c * spacing + jx - spacing
          nodes[i + 1] = r * spacing + jy - spacing
          nodes[i + 2] = 0
          const density = 0.5 + 0.5 * Math.sin(r * 0.15 + 1.3) * Math.cos(c * 0.12 + 0.7)
          nodes[i + 3] = 0.035 + density * 0.035
        }
      }
      const edgeList: number[] = []
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c
          if (c < cols - 1) edgeList.push(idx, idx + 1)
          if (r < rows - 1) edgeList.push(idx, idx + cols)
          if (r < rows - 1 && c < cols - 1 && ((r + c) % 2 === 0 || Math.sin(r * 3.1 + c * 2.7) > 0.15))
            edgeList.push(idx, idx + cols + 1)
          if (r < rows - 1 && c > 0 && Math.sin(r * 5.3 + c * 4.1) > 0.4) edgeList.push(idx, idx + cols - 1)
        }
      }
      edges = new Uint32Array(edgeList)
      edgeCount = edgeList.length / 2
      edgeKey = new Int32Array(edgeCount)
      order = new Uint32Array(edgeCount)
      bucketCount = new Int32Array(A_LEVELS * W_LEVELS)
      bucketStart = new Int32Array(A_LEVELS * W_LEVELS + 1)
    }

    const refreshCards = () => {
      const rects: Rect[] = []
      document.querySelectorAll(SEL).forEach((el) => {
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw) {
          rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
        }
      })
      cardRects = rects
    }

    /** One 60 Hz tick of the original simulation (dt as the original saw it at 60 fps). */
    const step = (dt: number) => {
      // ── Pointer pulse injection — only OUTSIDE cards ──
      if (ptr.x > 0 && !isInsideCard(ptr.x, ptr.y)) {
        const radius = ptr.down ? 220 : 160
        const intensity = ptr.down ? 0.35 : 0.2
        const r2 = radius * radius
        for (let i = 0; i < nodeCount; i++) {
          const ni = i * 4
          const nx = nodes[ni], ny = nodes[ni + 1]
          const dx = nx - ptr.x
          const dy = ny - ptr.y
          const d2 = dx * dx + dy * dy
          if (d2 < r2) {
            if (isInsideCard(nx, ny)) continue
            const s = 1 - Math.sqrt(d2) / radius
            nodes[ni + 2] = Math.min(1, nodes[ni + 2] + s * s * intensity)
          }
        }
      }

      // ── Active card — pulses radiate FROM the perimeter outward ──
      if (activeCard) {
        activeCardTime += dt
        const ht = activeCardTime
        const cr = activeCard.getBoundingClientRect()
        const cardRect = { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom }
        const beatPhase = (ht % 1.4) / 1.4
        const isCharging = beatPhase < 0.3
        const blastPhase = isCharging ? 0 : (beatPhase - 0.3) / 0.7
        if (isCharging) {
          const haloMax = 220
          const chargeStr = Math.pow(beatPhase / 0.3, 2) * 0.9
          for (let i = 0; i < nodeCount; i++) {
            const ni = i * 4
            const nx = nodes[ni], ny = nodes[ni + 1]
            if (isInsideCard(nx, ny)) continue
            const d = distToRect(nx, ny, cardRect)
            if (d < haloMax) {
              const s = 1 - d / haloMax
              nodes[ni + 2] = Math.min(1, nodes[ni + 2] + s * s * chargeStr * dt * 10)
            }
          }
        } else {
          const maxRadius = Math.max(vw, vh) * 1.2
          const ringRadius = blastPhase * maxRadius
          const ringWidth = 200 + blastPhase * 100
          const ringStrength = (1 - blastPhase * 0.6) * 0.95
          for (let i = 0; i < nodeCount; i++) {
            const ni = i * 4
            const nx = nodes[ni], ny = nodes[ni + 1]
            if (isInsideCard(nx, ny)) continue
            const dToEdge = distToRect(nx, ny, cardRect)
            const ringDist = Math.abs(dToEdge - ringRadius)
            if (ringDist < ringWidth) {
              const s = 1 - ringDist / ringWidth
              nodes[ni + 2] = Math.min(1, nodes[ni + 2] + s * s * ringStrength * dt * 18)
            }
            // Keep the perimeter glowing hot during blast (inner halo)
            if (dToEdge < 150) {
              const s = 1 - dToEdge / 150
              nodes[ni + 2] = Math.min(1, nodes[ni + 2] + s * 0.5 * dt * 8)
            }
          }
        }
      }

      // ── Pulse diffusion (4 passes — energy spreads fast) ──
      for (let pass = 0; pass < 4; pass++) {
        for (let e = 0; e < edgeCount; e++) {
          const ai = edges[e * 2] * 4
          const bi = edges[e * 2 + 1] * 4
          const diff = (nodes[ai + 2] - nodes[bi + 2]) * 0.045
          nodes[ai + 2] -= diff
          nodes[bi + 2] += diff
        }
      }
      // Decay — slow so energy lingers and travels far
      let maxPulse = 0
      for (let i = 0; i < nodeCount; i++) {
        const v = (nodes[i * 4 + 2] *= 0.945)
        if (v > maxPulse) maxPulse = v
      }
      return maxPulse
    }

    const render = (t: number) => {
      const breathe = 0.35 + 0.12 * Math.sin(t * 0.7) + 0.06 * Math.sin(t * 1.4 + 0.5)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      // ── Edges: bucket by (alpha, width), then one path per bucket ──
      bucketCount.fill(0)
      for (let e = 0; e < edgeCount; e++) {
        edgeKey[e] = -1
        const ai = edges[e * 2] * 4
        const bi = edges[e * 2 + 1] * 4
        const ax = nodes[ai], ay = nodes[ai + 1]
        const bx = nodes[bi], by = nodes[bi + 1]
        if ((ax < -30 && bx < -30) || (ax > vw + 30 && bx > vw + 30)) continue
        if ((ay < -30 && by < -30) || (ay > vh + 30 && by > vh + 30)) continue
        if (isInsideCard(ax, ay) || isInsideCard(bx, by)) continue
        const avgPulse = (nodes[ai + 2] + nodes[bi + 2]) * 0.5
        const baseA = (nodes[ai + 3] + nodes[bi + 3]) * 0.5 * breathe
        const alpha = baseA + avgPulse * 0.7
        if (alpha < 0.005) continue
        const aq = Math.min(A_LEVELS - 1, Math.round(Math.min(alpha, 0.6) * 255))
        if (aq === 0) continue
        const wq = Math.min(W_LEVELS - 1, Math.round((avgPulse * 0.8) / 0.05))
        const key = aq * W_LEVELS + wq
        edgeKey[e] = key
        bucketCount[key]++
      }
      let acc = 0
      for (let k = 0; k < bucketCount.length; k++) {
        bucketStart[k] = acc
        acc += bucketCount[k]
      }
      bucketStart[bucketCount.length] = acc
      // fill `order` (reuse bucketCount as a cursor)
      for (let k = 0; k < bucketCount.length; k++) bucketCount[k] = bucketStart[k]
      for (let e = 0; e < edgeCount; e++) {
        const k = edgeKey[e]
        if (k >= 0) order[bucketCount[k]++] = e
      }
      ctx.lineCap = 'round'
      for (let k = 0; k < bucketCount.length; k++) {
        const s = bucketStart[k], end = bucketStart[k + 1]
        if (s === end) continue
        ctx.beginPath()
        for (let j = s; j < end; j++) {
          const e = order[j]
          const ai = edges[e * 2] * 4
          const bi = edges[e * 2 + 1] * 4
          ctx.moveTo(nodes[ai], nodes[ai + 1])
          ctx.lineTo(nodes[bi], nodes[bi + 1])
        }
        ctx.strokeStyle = strokeStyles[(k / W_LEVELS) | 0]
        ctx.lineWidth = 0.2 + (k % W_LEVELS) * 0.05
        ctx.stroke()
      }

      // ── Pulse nodes: core dot + synapse glow sprite ──
      for (let i = 0; i < nodeCount; i++) {
        const ni = i * 4
        const p = nodes[ni + 2]
        if (p < 0.04) continue
        const x = nodes[ni], y = nodes[ni + 1]
        if (x < -10 || x > vw + 10 || y < -10 || y > vh + 10) continue
        if (isInsideCard(x, y)) continue
        const r = 0.3 + p * 2.5
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fillStyle = dotStyles[Math.round(Math.min(p * 0.8, 0.85) * 255)]
        ctx.fill()
        if (p > 0.15) {
          const gr = 4 + p * 18
          ctx.globalAlpha = p
          ctx.drawImage(sprite, x - gr, y - gr, gr * 2, gr * 2)
          ctx.globalAlpha = 1
        }
      }
    }

    let maxPulse = 0
    const frame = (now: number) => {
      raf = 0
      if (!running) return
      // Card clean zones refresh every ~250ms
      if (now - cardRefresh > 250) {
        cardRefresh = now
        refreshCards()
      }
      // Fixed-step simulation (max 4 catch-up steps, like the original's 33ms dt cap)
      if (!lastSim) lastSim = now - STEP_MS
      let steps = Math.floor((now - lastSim) / STEP_MS)
      if (steps > 0) {
        if (steps > 4) {
          steps = 4
          lastSim = now
        } else lastSim += steps * STEP_MS
        for (let s = 0; s < steps; s++) {
          maxPulse = step(STEP_MS / 1000)
          simTime += STEP_MS
        }
      }
      // Draw rate: full when something is lit or the pointer is moving;
      // 30 fps on low-power / touch; 20 fps when only the breathing moves.
      const busy = maxPulse > 0.004 || !!activeCard || now - ptr.movedAt < 1500
      const minGap = !busy ? 50 : lowPower() ? 33 : 0
      if (now - lastDraw >= minGap - 1) {
        lastDraw = now
        render(simTime * 0.001)
      }
      raf = requestAnimationFrame(frame)
    }

    const start = () => {
      if (running || reducedMq.matches || document.hidden) return
      running = true
      lastSim = 0
      raf = requestAnimationFrame(frame)
    }
    const stop = () => {
      running = false
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    }
    const staticFrame = () => {
      refreshCards()
      render(simTime * 0.001)
    }

    const size = () => {
      vw = window.innerWidth
      vh = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, coarse.matches ? 1 : 1.5)
      canvas.width = Math.round(vw * dpr)
      canvas.height = Math.round(vh * dpr)
      canvas.style.width = `${vw}px`
      canvas.style.height = `${vh}px`
      buildNetwork()
      if (!running) staticFrame()
    }
    let resizeTimer = 0
    const onResize = () => {
      window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(size, 150)
    }

    const onPointerMove = (e: PointerEvent) => {
      ptr.x = e.clientX
      ptr.y = e.clientY
      ptr.movedAt = performance.now()
    }
    const setActive = (target: EventTarget | null) => {
      const card = (target as Element | null)?.closest?.(SEL)
      if (card && card !== activeCard) {
        activeCard = card
        activeCardTime = 0
      }
    }
    const onPointerDown = (e: PointerEvent) => {
      ptr.down = true
      ptr.x = e.clientX
      ptr.y = e.clientY
      ptr.movedAt = performance.now()
      setActive(e.target)
    }
    const onPointerUp = () => {
      ptr.down = false
    }
    const onMouseEnter = (e: MouseEvent) => setActive(e.target)
    const onMouseLeave = (e: MouseEvent) => {
      const target = e.relatedTarget as Element | null
      if (!target || !target.closest?.(SEL)) {
        activeCard = null
        activeCardTime = 0
      }
    }
    const onTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0]
      if (touch) {
        ptr.x = touch.clientX
        ptr.y = touch.clientY
        ptr.down = true
        ptr.movedAt = performance.now()
      }
    }
    const onTouchEnd = () => {
      ptr.down = false
    }
    const onVisibility = () => (document.hidden ? stop() : start())
    const onReduced = () => {
      if (reducedMq.matches) {
        stop()
        staticFrame()
      } else start()
    }

    size()
    start()

    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVisibility)
    reducedMq.addEventListener('change', onReduced)
    document.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('pointerdown', onPointerDown, { passive: true })
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('mouseover', onMouseEnter, { passive: true })
    document.addEventListener('mouseout', onMouseLeave, { passive: true })
    document.addEventListener('touchmove', onTouchMove, { passive: true })
    document.addEventListener('touchend', onTouchEnd)

    return () => {
      stop()
      window.clearTimeout(resizeTimer)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibility)
      reducedMq.removeEventListener('change', onReduced)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('mouseover', onMouseEnter)
      document.removeEventListener('mouseout', onMouseLeave)
      document.removeEventListener('touchmove', onTouchMove)
      document.removeEventListener('touchend', onTouchEnd)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none animate-[veinsIn_.9s_ease-out]"
      style={{ zIndex: 0 }}
      aria-hidden="true"
    />
  )
}
