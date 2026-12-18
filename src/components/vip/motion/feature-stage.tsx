'use client'

import Image, { type StaticImageData } from 'next/image'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import { accentStyle, type Accent } from '@/lib/vip/motion'

export interface StageScene {
  key: string
  label: string
  accent: Accent
  image: StaticImageData
  /** object-position for the picture, e.g. "center 30%". */
  position?: string
}

/** Before the animated stage loads (and with no JS): the first scene, still. */
function StillStage({ scene }: { scene: StageScene }) {
  return (
    <div className="sticky top-[11vh] h-[78vh] max-h-[760px]" style={accentStyle(scene.accent)}>
      <div className="relative h-full overflow-hidden rounded-[28px] border border-white/10 bg-[#0b1220]">
        <Image src={scene.image} alt="" fill sizes="(min-width: 1152px) 600px, 52vw" placeholder="blur" className="object-cover" style={{ objectPosition: scene.position ?? 'center' }} />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070b14]/90 via-[#070b14]/10 to-[#070b14]/20" />
      </div>
    </div>
  )
}

const StageVisual = dynamic(() => import('./stage-visual'), { ssr: false })

/**
 * The landing's scroll stage (desktop, lg+). A picture stage stays pinned
 * (position: sticky) on the left while the feature write-ups scroll past on
 * the right; the stage crossfades to each feature's picture as it reaches the
 * middle of the screen, drifts with the scroll (parallax), and its light takes
 * on that feature's accent colour (stage-visual.tsx, Framer Motion).
 *
 * Content stays server-rendered: `children` are the feature articles, each
 * marked `data-scene="<index>"`. Below lg the stage is not shown, its code is
 * never fetched, and the articles keep their own pictures (stacked cards).
 * This wrapper only tracks which feature is in focus (one IntersectionObserver).
 */
export function FeatureStage({ scenes, children }: { scenes: StageScene[]; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const [desktop, setDesktop] = useState(false)

  useEffect(() => {
    const el = root.current
    if (!el) return
    const mq = window.matchMedia('(min-width: 1024px)')
    const sync = () => setDesktop(mq.matches)
    sync()
    mq.addEventListener('change', sync)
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
    return () => {
      io.disconnect()
      mq.removeEventListener('change', sync)
    }
  }, [])

  // Mark the feature in focus so its card lights up (vip.css [data-scene]).
  useEffect(() => {
    root.current?.querySelectorAll<HTMLElement>('[data-scene]').forEach((x) => {
      if (Number(x.dataset.scene) === active) x.setAttribute('data-active', '')
      else x.removeAttribute('data-active')
    })
  }, [active])

  return (
    <div ref={root} data-stage-ready={desktop ? '' : undefined} className="lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-10">
      <div className="hidden lg:block" aria-hidden="true">
        {desktop ? <StageVisual scenes={scenes} active={active} target={root} /> : <StillStage scene={scenes[0]} />}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-1 lg:gap-[16vh] lg:py-[10vh]">{children}</div>
    </div>
  )
}
