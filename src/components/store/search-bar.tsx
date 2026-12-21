'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { Search, X, Loader2, CornerDownLeft } from 'lucide-react'
import { formatPrice } from '@/lib/utils'
import { productImage, isFallbackImage } from '@/lib/product-image'
import { displayPrice } from '@/lib/display-price'

interface Suggestion {
  id: string
  name: string
  slug: string
  price: number
  variants?: { price: number }[]
  images: { url: string }[]
  category?: { name: string } | null
}

type Option =
  | { kind: 'product'; id: string; href: string; product: Suggestion }
  | { kind: 'didYouMean'; id: string; href: string; text: string }
  | { kind: 'all'; id: string; href: string }

/**
 * Store search box with type-ahead suggestions (typo-tolerant, from
 * /api/products/search?format=suggest). ARIA 1.2 combobox: arrow keys move
 * through the list, Enter opens the highlighted entry (or searches), Escape
 * closes it.
 */
export function SearchBar({
  autoFocus = false,
  onClose,
  variant = 'inline',
  defaultValue = '',
}: {
  autoFocus?: boolean
  onClose?: () => void
  variant?: 'inline' | 'full'
  defaultValue?: string
}) {
  const router = useRouter()
  const uid = useId()
  const listId = `${uid}-list`
  const [q, setQ] = useState(defaultValue)
  const [items, setItems] = useState<Suggestion[]>([])
  const [didYouMean, setDidYouMean] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [searched, setSearched] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setItems([])
      setDidYouMean(null)
      setSearched('')
      setLoading(false)
      return
    }
    setLoading(true)
    const ctrl = new AbortController()
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/products/search?q=${encodeURIComponent(term)}&limit=6&format=suggest`, { signal: ctrl.signal })
        if (res.ok) {
          const data = await res.json()
          setItems(Array.isArray(data?.products) ? data.products : [])
          setDidYouMean(typeof data?.didYouMean === 'string' ? data.didYouMean : null)
          setSearched(term)
          setActive(-1)
        }
      } catch {
        /* aborted or offline: keep the last list */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    }, 200)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [q])

  const term = q.trim()
  const options: Option[] = []
  if (term.length >= 2 && searched) {
    if (didYouMean) options.push({ kind: 'didYouMean', id: `${uid}-dym`, href: `/search?q=${encodeURIComponent(didYouMean)}`, text: didYouMean })
    for (const p of items) options.push({ kind: 'product', id: `${uid}-p-${p.id}`, href: `/products/${p.slug}`, product: p })
    if (items.length > 0) options.push({ kind: 'all', id: `${uid}-all`, href: `/search?q=${encodeURIComponent(term)}` })
  }
  const showList = open && options.length > 0
  const showEmpty = open && term.length >= 2 && !loading && searched === term && options.length === 0

  const go = (href: string) => {
    setOpen(false)
    router.push(href)
    onClose?.()
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (showList && active >= 0 && options[active]) return go(options[active].href)
    if (!term) return
    go(`/search?q=${encodeURIComponent(term)}`)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) setOpen(true)
      if (options.length) setActive((i) => (i + 1) % options.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (options.length) setActive((i) => (i <= 0 ? options.length - 1 : i - 1))
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        setOpen(false)
        setActive(-1)
      } else if (q) {
        setQ('')
      }
    } else if (e.key === 'Home' && showList) {
      setActive(0)
    } else if (e.key === 'End' && showList) {
      setActive(options.length - 1)
    }
  }

  const activeId = showList && active >= 0 ? options[active]?.id : undefined

  return (
    <div ref={ref} className={`relative ${variant === 'full' ? 'w-full' : 'w-full max-w-md'}`}>
      <form onSubmit={submit} role="search" className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40" aria-hidden />
          <label htmlFor={`${uid}-input`} className="sr-only">Search products</label>
          <input
            id={`${uid}-input`}
            type="search"
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            autoComplete="off"
            spellCheck={false}
            autoFocus={autoFocus}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setOpen(true)
            }}
            onFocus={() => q && setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="Search peptides, stacks, categories…"
            className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500 [&::-webkit-search-cancel-button]:hidden"
          />
          {loading ? (
            <Loader2 className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-white/40 animate-spin" aria-label="Searching" />
          ) : q ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQ('')
                setItems([])
                setDidYouMean(null)
                setOpen(false)
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>
      </form>

      <ul
        id={listId}
        role="listbox"
        aria-label="Search suggestions"
        hidden={!showList}
        className="absolute left-0 right-0 mt-2 glass rounded-xl shadow-xl overflow-hidden z-50 max-h-[70vh] overflow-y-auto"
      >
        {showList &&
          options.map((o, i) => {
            const on = i === active
            const base = `flex items-center gap-3 p-3 cursor-pointer transition-colors ${on ? 'bg-white/10' : 'hover:bg-white/5'}`
            if (o.kind === 'didYouMean') {
              return (
                <li key={o.id} id={o.id} role="option" aria-selected={on} onMouseDown={(e) => e.preventDefault()} onClick={() => go(o.href)} onMouseEnter={() => setActive(i)} className={`${base} text-sm text-white/70 border-b border-white/10`}>
                  Did you mean <span className="font-semibold text-brand-300">{o.text}</span>?
                </li>
              )
            }
            if (o.kind === 'all') {
              return (
                <li key={o.id} id={o.id} role="option" aria-selected={on} onMouseDown={(e) => e.preventDefault()} onClick={() => go(o.href)} onMouseEnter={() => setActive(i)} className={`${base} text-xs text-brand-400 border-t border-white/10`}>
                  <CornerDownLeft className="w-3.5 h-3.5" aria-hidden /> See all results for &quot;{term}&quot;
                </li>
              )
            }
            const p = o.product
            const price = displayPrice(p)
            return (
              <li key={o.id} id={o.id} role="option" aria-selected={on} onMouseDown={(e) => e.preventDefault()} onClick={() => go(o.href)} onMouseEnter={() => setActive(i)} className={base}>
                <div className="w-10 h-10 rounded-lg bg-dark-800 shrink-0 overflow-hidden">
                  <Image
                    src={productImage(p)}
                    alt=""
                    width={40}
                    height={40}
                    className={`w-full h-full ${isFallbackImage(p) ? 'object-contain p-1' : 'object-cover'}`}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white truncate">{p.name}</p>
                  {p.category && <p className="text-xs text-white/40">{p.category.name}</p>}
                </div>
                <span className="text-sm font-semibold text-white">{price !== null ? formatPrice(price) : '—'}</span>
              </li>
            )
          })}
      </ul>

      {showEmpty && (
        <div role="status" className="absolute left-0 right-0 mt-2 glass rounded-xl shadow-xl p-4 text-center text-white/40 text-sm z-50">
          No matches for &quot;{term}&quot;
        </div>
      )}
    </div>
  )
}
