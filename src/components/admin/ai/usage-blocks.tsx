import { EmptyRow, tdCls, thCls } from '@/components/admin/list-kit'

const fmt = (n: number) => n.toLocaleString('en-US')

/** Tokens per day as plain bars (server-rendered, no chart library). */
export function DayBars({ days }: { days: { day: string; tokens: number; calls: number; errors: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.tokens))
  return (
    <div className="glass overflow-x-auto rounded-2xl" data-testid="ai-usage-days">
      <h2 className="px-5 pt-4 text-lg font-semibold">Tokens by day</h2>
      <table className="mt-2 w-full min-w-[560px]">
        <thead>
          <tr className="border-b border-white/5 text-left">
            <th className={thCls}>Day (UTC)</th>
            <th className={thCls}>Tokens</th>
            <th className={`${thCls} text-right`}>Calls</th>
            <th className={`${thCls} text-right`}>Errors</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {days.length === 0 && <EmptyRow colSpan={4}>No AI calls in this range.</EmptyRow>}
          {days.map((d) => (
            <tr key={d.day}>
              <td className={`${tdCls} whitespace-nowrap text-white/70`}>{d.day}</td>
              <td className={`${tdCls} w-full`}>
                <div className="flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/5">
                    <div className="h-full rounded-full bg-brand-400" style={{ width: `${Math.max(1, Math.round((d.tokens / max) * 100))}%` }} />
                  </div>
                  <span className="w-24 text-right tabular-nums">{fmt(d.tokens)}</span>
                </div>
              </td>
              <td className={`${tdCls} text-right tabular-nums`}>{fmt(d.calls)}</td>
              <td className={`${tdCls} text-right tabular-nums ${d.errors ? 'text-amber-300' : 'text-white/40'}`}>{fmt(d.errors)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function SmallTable({ title, cols, rows, empty }: { title: string; cols: string[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <div className="glass overflow-x-auto rounded-2xl">
      <h2 className="px-5 pt-4 text-lg font-semibold">{title}</h2>
      <table className="mt-2 w-full">
        <thead>
          <tr className="border-b border-white/5 text-left">
            {cols.map((c, i) => (
              <th key={c} className={`${thCls} ${i > 0 ? 'text-right' : ''}`}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {rows.length === 0 && <EmptyRow colSpan={cols.length}>{empty}</EmptyRow>}
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j} className={`${tdCls} ${j > 0 ? 'text-right tabular-nums' : ''}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
