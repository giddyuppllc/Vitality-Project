'use client'

import { useState, useEffect } from 'react'
import { X, FlaskConical } from 'lucide-react'

export function RuoBanner() {
  // Rendered on the server (so it takes its place in the header with no
  // layout shift); the layout's inline script hides it before paint for a
  // visitor who already dismissed it, and this effect then unmounts it.
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    const dismissed = localStorage.getItem('ruo-banner-dismissed')
    if (dismissed) setVisible(false)
  }, [])

  const dismiss = () => {
    localStorage.setItem('ruo-banner-dismissed', '1')
    setVisible(false)
  }

  if (!visible) return null

  return (
    <div
      id="ruo-banner"
      suppressHydrationWarning
      className="relative bg-[#1b1f4a]/90 border-b border-brand-500/25 backdrop-blur-md"
    >
      <div className="max-w-7xl mx-auto px-4 py-1.5 sm:py-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[11px] sm:text-xs leading-snug text-white/70">
          <FlaskConical className="w-3.5 h-3.5 text-brand-400 shrink-0" />
          <span>
            <strong className="text-white/80">Research Use Only.</strong> All products are strictly for laboratory and research purposes. Not for human consumption. Not evaluated or approved by the FDA.
          </span>
        </div>
        <button type="button" onClick={dismiss} aria-label="Dismiss notice" className="text-white/60 hover:text-white transition-colors shrink-0 w-11 h-11 -my-2 -mr-3 flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}
