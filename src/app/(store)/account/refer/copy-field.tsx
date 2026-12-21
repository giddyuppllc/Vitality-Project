'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex gap-2">
      <label className="sr-only" htmlFor="copy-field">{label}</label>
      <input
        id="copy-field"
        readOnly
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        className="flex-1 min-w-0 rounded-xl bg-white/5 border border-white/10 px-3 py-2.5 text-sm font-mono text-white/80"
      />
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          } catch {
            /* select-and-copy by hand still works */
          }
        }}
        className="inline-flex items-center gap-1.5 px-4 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium"
      >
        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}
