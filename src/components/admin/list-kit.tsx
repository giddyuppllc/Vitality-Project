import Link from 'next/link'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'

/**
 * Small server-rendered building blocks shared by the admin list pages
 * (newsletter, abandoned carts, chat transcripts, click log, …). Filters are
 * plain GET forms, so every list is a shareable URL and works without JS.
 */

export const thCls = 'px-5 py-3.5 text-xs font-medium text-white/40 uppercase tracking-wider'
export const tdCls = 'px-5 py-3.5 text-sm'
export const inputCls =
  'bg-dark-700 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none focus:border-brand-400/60'
export const buttonCls =
  'inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-dark-700 hover:bg-dark-600 border border-white/10 text-sm text-white/70 hover:text-white transition-colors'

export function StatCard({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'warn' | 'brand' }) {
  const color = tone === 'good' ? 'text-emerald-400' : tone === 'warn' ? 'text-amber-400' : tone === 'brand' ? 'text-brand-400' : 'text-white'
  return (
    <div className="glass rounded-2xl p-4">
      <p className="text-xs uppercase tracking-wider text-white/40">{label}</p>
      <p className={`text-2xl font-bold mt-1 tabular-nums ${color}`}>{value}</p>
      {hint ? <p className="text-xs text-white/35 mt-1">{hint}</p> : null}
    </div>
  )
}

export function ExportLink({ href, label = 'Export CSV' }: { href: string; label?: string }) {
  return (
    <a href={href} className={buttonCls}>
      <Download className="w-4 h-4" /> {label}
    </a>
  )
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-5 py-14 text-center text-sm text-white/35">
        {children}
      </td>
    </tr>
  )
}

/** Builds a list URL keeping the current filters; null/'' values are dropped. */
export function hrefWith(base: string, params: Record<string, string | number | null | undefined>) {
  const usp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') usp.set(k, String(v))
  const qs = usp.toString()
  return qs ? `${base}?${qs}` : base
}

export function Pager({ page, pages, href }: { page: number; pages: number; href: (n: number) => string }) {
  if (pages <= 1) return null
  return (
    <div className="flex items-center justify-between mt-4 text-sm text-white/50">
      <span>
        Page {page} of {pages}
      </span>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={href(page - 1)} className={buttonCls}>
            <ChevronLeft className="w-4 h-4" /> Newer
          </Link>
        ) : null}
        {page < pages ? (
          <Link href={href(page + 1)} className={buttonCls}>
            Older <ChevronRight className="w-4 h-4" />
          </Link>
        ) : null}
      </div>
    </div>
  )
}

export function TabLinks({ tabs, active }: { tabs: Array<{ key: string; label: string; href: string; count?: number }>; active: string }) {
  return (
    <div className="flex flex-wrap gap-2 mb-6">
      {tabs.map((t) => {
        const on = t.key === active
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors border ${
              on ? 'bg-brand-500 text-white border-brand-500' : 'bg-white/5 text-white/70 hover:bg-white/10 border-white/10'
            }`}
          >
            <span>{t.label}</span>
            {t.count !== undefined ? (
              <span className={`text-xs px-1.5 py-0.5 rounded ${on ? 'bg-white/20' : 'bg-white/10'}`}>{t.count.toLocaleString()}</span>
            ) : null}
          </Link>
        )
      })}
    </div>
  )
}

export function fmtDateTime(d: Date | string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(d))
}

export function fmtAge(d: Date | string, now = Date.now()) {
  const ms = now - new Date(d).getTime()
  const h = Math.floor(ms / 3_600_000)
  if (h < 1) return 'under 1h'
  if (h < 48) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

export function pct(n: number) {
  return `${Math.round(n * 1000) / 10}%`
}
