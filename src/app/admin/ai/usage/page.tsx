import Link from 'next/link'
import { Search } from 'lucide-react'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { rangeFrom, recentErrors, usageByDay, usageSummary } from '@/lib/ai/admin-data'
import { aiErrorText, type AiErrorCode } from '@/lib/ai/providers'
import { ExportLink, StatCard, buttonCls, fmtDateTime, hrefWith, inputCls } from '@/components/admin/list-kit'
import { DayBars, SmallTable } from '@/components/admin/ai/usage-blocks'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'AI tools — Usage' }

const fmt = (n: number) => n.toLocaleString('en-US')
const usd = (n: number | null) => (n === null ? '—' : `$${n.toFixed(n < 1 ? 4 : 2)}`)
const ASSISTANT_LABEL: Record<string, string> = { store: 'Store chat', clubhouse: 'Clubhouse assistant' }

export default async function AiUsagePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; assistant?: string }> }) {
  await requireAdminPage()
  const sp = await searchParams
  const r = rangeFrom(sp)
  const assistant = sp.assistant === 'store' || sp.assistant === 'clubhouse' ? sp.assistant : ''
  const f = { from: r.from, to: r.to, assistantKey: assistant || null }
  const [s, days, errors, labels] = await Promise.all([usageSummary(f), usageByDay(f), recentErrors(f), getTierLabels()])
  const tierName = (t: string | null) => (t ? ((labels as Record<string, string>)[t] ?? t) : 'Store visitors')

  return (
    <div className="space-y-6">
      <form method="get" action="/admin/ai/usage" className="glass flex flex-wrap items-end gap-3 rounded-2xl p-4">
        <div>
          <label htmlFor="ai-from" className="mb-1 block text-xs text-white/40">From</label>
          <input id="ai-from" type="date" name="from" defaultValue={r.fromStr} className={inputCls} />
        </div>
        <div>
          <label htmlFor="ai-to" className="mb-1 block text-xs text-white/40">To</label>
          <input id="ai-to" type="date" name="to" defaultValue={r.toStr} className={inputCls} />
        </div>
        <div>
          <label htmlFor="ai-assistant" className="mb-1 block text-xs text-white/40">Assistant</label>
          <select id="ai-assistant" name="assistant" defaultValue={assistant} className={inputCls}>
            <option value="">Both</option>
            <option value="clubhouse">Clubhouse assistant</option>
            <option value="store">Store chat</option>
          </select>
        </div>
        <button type="submit" className={buttonCls}><Search className="h-4 w-4" /> Show</button>
        <span className="ml-auto">
          <ExportLink href={hrefWith('/api/admin/ai/usage/export', { from: r.fromStr, to: r.toStr, assistant: assistant || null })} />
        </span>
      </form>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Tokens" value={fmt(s.totalTokens)} hint={`${fmt(s.inputTokens)} in · ${fmt(s.outputTokens)} out`} tone="brand" />
        <StatCard label="Calls" value={fmt(s.calls)} />
        <StatCard label="Estimated cost" value={usd(s.costUsd)} hint={s.costUsd === null ? 'Add prices on the Provider tab' : 'From your $/1M prices'} />
        <StatCard label="Errors" value={fmt(s.errors)} tone={s.errors ? 'warn' : undefined} />
      </div>

      <DayBars days={days} />

      <div className="grid gap-6 lg:grid-cols-2">
        <SmallTable
          title="By level"
          cols={['Level', 'Tokens', 'Calls']}
          rows={s.byTier.map((t) => [tierName(t.tier), fmt(t.tokens), fmt(t.calls)])}
          empty="No usage yet."
        />
        <SmallTable
          title="By assistant"
          cols={['Assistant', 'Tokens', 'Calls']}
          rows={s.byAssistant.map((a) => [ASSISTANT_LABEL[a.assistantKey] ?? a.assistantKey, fmt(a.tokens), fmt(a.calls)])}
          empty="No usage yet."
        />
      </div>

      <SmallTable
        title="Top members"
        cols={['Member', 'Tokens', 'Calls', 'Est. cost']}
        rows={s.topUsers.map((u) => [
          <Link key={u.userId} href={`/admin/ai/usage/${u.userId}`} className="text-brand-300 hover:text-brand-200">{u.email ?? u.userId}</Link>,
          fmt(u.tokens),
          fmt(u.calls),
          usd(u.costUsd),
        ])}
        empty="No signed-in member has used AI in this range."
      />

      <SmallTable
        title="By model"
        cols={['Provider · model', 'Tokens', 'Calls']}
        rows={s.byModel.map((m) => [`${m.provider} · ${m.model}`, fmt(m.tokens), fmt(m.calls)])}
        empty="No usage yet."
      />

      <SmallTable
        title="Recent errors"
        cols={['When', 'Assistant', 'Model', 'Error']}
        rows={errors.map((e) => [
          fmtDateTime(e.createdAt),
          ASSISTANT_LABEL[e.assistantKey] ?? e.assistantKey,
          `${e.provider} · ${e.model}`,
          e.errorCode ? aiErrorText(e.errorCode as AiErrorCode) ?? e.errorCode : '—',
        ])}
        empty="No errors in this range."
      />
    </div>
  )
}
