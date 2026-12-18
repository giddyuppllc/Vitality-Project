'use client'

import Image, { type StaticImageData } from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, LazyMotion, domAnimation, m, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { ACCENTS, DURATION, EASE, accentStyle, type Accent } from '@/lib/vip/motion'

export interface StageScene {
  key: string
  label: string
  accent: Accent
  image: StaticImageData
  /** object-position for the picture, e.g. "center 30%". */
  position?: string
}

/**
 * The landing's scroll stage (desktop, lg+). A picture stage stays pinned
 * (position: sticky) on the left while the feature write-ups scroll past on
 * the right; the stage crossfades to each feature's picture as it reaches the
 * middle of the screen, drifts with the scroll (parallax), and its light takes
 * on that feature's accent colour.
 *
 * Content stays server-rendered: `children` are the feature articles, each
 * marked `data-scene="<index>"`. Below lg the stage is not shown and the
 * articles keep their own pictures (normal stacked cards). Reduced motion:
 * the stage still follows along, but switches without fades or drift.
 */
export function FeatureStage({ scenes, children }: { scenes: StageScene[]; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const [ready, setReady] = useState(false)
  const reduce = useReducedMotion()

  useEffect(() => {
    const el = root.current
    if (!el) return
    const items = [...el.querySelectorAll<HTMLElement>('[data-scene]')]
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.scene) || 0)
        }
      },
      { rootMargin: '-48% 0px -48% 0px' },
    )
    items.forEach((x) => io.observe(x))
    setReady(true)
    return () => io.disconnect()
  }, [])

  // Mark the feature in focus so its card lights up (vip.css [data-scene]).
  useEffect(() => {
    root.current?.querySelectorAll<HTMLElement>('[data-scene]').forEach((x) => {
      if (Number(x.dataset.scene) === active) x.setAttribute('data-active', '')
      else x.removeAttribute('data-active')
    })
  }, [active])

  const { scrollYProgress } = useScroll({ target: root, offset: ['start end', 'end start'] })
  const drift = useTransform(scrollYProgress, [0, 1], reduce ? ['0%', '0%'] : ['-7%', '7%'])
  const progress = useSpring(useTransform(scrollYProgress, [0.15, 0.85], [0, 1]), { stiffness: 120, damping: 30, mass: 0.4 })
  const scene = scenes[active] ?? scenes[0]
  const fade = { duration: reduce ? 0 : 0.9, ease: EASE.inOut }

  return (
    <LazyMotion features={domAnimation} strict>
      <div ref={root} data-stage-ready={ready ? '' : undefined} className="lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-10">
        <div className="hidden lg:block" aria-hidden="true">
          <div className="sticky top-[11vh] h-[78vh] max-h-[760px]" style={accentStyle(scene.accent)}>
            {/* Accent light behind the stage, crossfading per feature. */}
            {scenes.map((s, i) => (
              <m.div
                key={`glow-${s.key}`}
                className="pointer-events-none absolute -inset-10 rounded-[48px]"
                style={{ background: `radial-gradient(closest-side, rgb(${ACCENTS[s.accent].rgb} / 0.32), transparent)` }}
                initial={false}
                animate={{ opacity: i === active ? 1 : 0 }}
                transition={fade}
              />
            ))}
            <div className="relative h-full overflow-hidden rounded-[28px] border border-white/10 bg-[#0b1220] shadow-[0_40px_90px_-40px_rgba(0,0,0,0.9)]">
              {scenes.map((s, i) => (
                <m.div
                  key={s.key}
                  className="absolute inset-0"
                  initial={false}
                  animate={{ opacity: i === active ? 1 : 0, scale: i === active || reduce ? 1 : 1.08 }}
                  transition={fade}
                >
                  <m.div className="absolute inset-x-0 -top-[8%] h-[116%]" style={{ y: drift }}>
                    <Image
                      src={s.image}
                      alt=""
                      fill
                      sizes="(min-width: 1152px) 600px, 52vw"
                      placeholder="blur"
                      className="object-cover"
                      style={{ objectPosition: s.position ?? 'center' }}
                    />
                  </m.div>
                </m.div>
              ))}
              <div className="absolute inset-0 bg-gradient-to-t from-[#070b14]/90 via-[#070b14]/10 to-[#070b14]/20" />
              {/* The current feature's name, sliding in over the picture. */}
              <div className="absolute inset-x-0 bottom-0 p-7">
                <AnimatePresence mode="wait" initial={false}>
                  <m.p
                    key={scene.key}
                    className="vip-accent-ink text-sm font-bold uppercase tracking-[0.22em]"
                    initial={{ opacity: 0, y: reduce ? 0 : 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: reduce ? 0 : -10 }}
                    transition={{ duration: reduce ? 0 : DURATION.base, ease: EASE.out }}
                  >
                    {scene.label}
                  </m.p>
                </AnimatePresence>
                <div className="mt-4 flex gap-1.5">
                  {scenes.map((s, i) => (
                    <span key={s.key} className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
                      <m.span
                        className="block h-full origin-left rounded-full"
                        style={{ background: ACCENTS[s.accent].hex }}
                        initial={false}
                        animate={{ scaleX: i <= active ? 1 : 0 }}
                        transition={{ duration: reduce ? 0 : DURATION.slow, ease: EASE.out }}
                      />
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {/* Overall scroll progress along the stage's edge. */}
            <m.span
              className="absolute -right-4 top-6 bottom-6 w-[3px] origin-top rounded-full"
              style={{ scaleY: progress, background: 'linear-gradient(to bottom, var(--vip-accent), transparent)' }}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-1 lg:gap-[16vh] lg:py-[10vh]">{children}</div>
      </div>
    </LazyMotion>
  )
}
