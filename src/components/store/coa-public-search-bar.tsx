'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Search, X } from 'lucide-react'

export function CoaPublicSearchBar({ defaultValue = '' }: { defaultValue?: string }) {
  const router = useRouter()
  const params = useSearchParams()
  const [value, setValue] = useState(defaultValue)
  const [, startTransition] = useTransition()

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault()
    const q = value.trim()
    const usp = new URLSearchParams(params?.toString() ?? '')
    if (q) usp.set('q', q)
    else usp.delete('q')
    startTransition(() => router.push(`/coa${usp.toString() ? `?${usp}` : ''}`))
  }

  const clear = () => {
    setValue('')
    startTransition(() => router.push('/coa'))
  }

  return (
    <form
      onSubmit={submit}
      role="search"
      className="glass rounded-2xl flex items-center gap-2 sm:gap-3 pl-4 pr-2 sm:px-5 py-2 sm:py-3 focus-within:!border-brand-400/60 focus-within:shadow-[0_0_0_4px_rgba(129,147,248,0.15),0_16px_40px_-20px_rgba(98,112,242,0.8)]"
    >
      <Search className="w-5 h-5 text-white/40 shrink-0" />
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search by compound name, lot number, or strength..."
        aria-label="Search certificates by compound name, lot number, or strength"
        className="flex-1 min-w-0 min-h-11 bg-transparent text-base text-white placeholder:text-white/50 outline-none"
        autoFocus
      />
      {value && (
        <button
          type="button"
          onClick={clear}
          className="w-11 h-11 flex items-center justify-center rounded-full text-white/60 hover:text-white hover:bg-white/5 transition-colors"
          aria-label="Clear search"
        >
          <X className="w-4 h-4" />
        </button>
      )}
      <button
        type="submit"
        className="min-h-11 rounded-xl text-xs uppercase tracking-widest text-brand-200 hover:text-white hover:bg-brand-500/20 px-3 sm:px-4 font-semibold"
      >
        Search
      </button>
    </form>
  )
}
