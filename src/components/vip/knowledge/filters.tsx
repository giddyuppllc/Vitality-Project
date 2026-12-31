import Link from 'next/link'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Search box + chip filters for the research and video indexes (plain GET forms, no client JS). */
export function SearchBox({ action, q, hidden, label, placeholder }: { action: string; q: string; hidden: Record<string, string>; label: string; placeholder: string }) {
  return (
    <form action={action} method="get" role="search" className="mb-4">
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label className="relative block">
        <span className="sr-only">{label}</span>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" aria-hidden="true" />
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder={placeholder}
          maxLength={80}
          className="vip-focus h-12 w-full rounded-2xl border border-white/10 bg-white/[0.05] pl-10 pr-3 text-[15px] text-white placeholder:text-white/50"
        />
      </label>
    </form>
  )
}

export function Chips({ items, label }: { items: { key: string; label: string; href: string; on: boolean }[]; label: string }) {
  if (items.length <= 1) return null
  return (
    <nav className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden" aria-label={label}>
      {items.map((c) => (
        <Link
          key={c.key || 'all'}
          href={c.href}
          aria-current={c.on ? 'page' : undefined}
          className={cn(
            'vip-focus inline-flex min-h-[36px] shrink-0 items-center rounded-full border px-3.5 text-sm',
            c.on ? 'border-brand-300/60 bg-brand-500/20 text-white' : 'border-white/10 bg-white/[0.03] text-white/70 hover:text-white',
          )}
        >
          {c.label}
        </Link>
      ))}
    </nav>
  )
}

export function hrefWith(base: string, params: Record<string, string>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v)
  const s = sp.toString()
  return s ? `${base}?${s}` : base
}
