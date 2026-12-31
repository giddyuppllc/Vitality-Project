'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** A member's offer code with a copy button. */
export function CopyCode({ code }: { code: string }) {
  const [done, setDone] = useState(false)
  return (
    <span className="inline-flex items-center gap-2 rounded-xl border border-dashed border-brand-300/50 bg-brand-500/10 py-1.5 pl-3 pr-1.5">
      <code className="font-mono text-base font-semibold tracking-wider text-white" data-testid="offer-code">{code}</code>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code)
            setDone(true)
            setTimeout(() => setDone(false), 1800)
          } catch {
            setDone(false)
          }
        }}
        className="vip-focus inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/15"
        aria-label={`Copy code ${code}`}
      >
        {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
        {done ? 'Copied' : 'Copy'}
      </button>
    </span>
  )
}
