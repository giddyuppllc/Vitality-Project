import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { memberDetail, rangeFrom, usageByDay, usageRows } from '@/lib/ai/admin-data'
import { ExportLink, StatCard, fmtDateTime, hrefWith } from '@/components/admin/list-kit'
import { DayBars, SmallTable } from '@/components/admin/ai/usage-blocks'
import { MemberOverrideForm } from '@/components/admin/ai/ai-admin-forms'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'AI tools — Member usage' }

const fmt = (n: number) => n.toLocaleString('en-US')

export default async function AiMemberUsagePage({ params, searchParams }: { params: Promise<{ userId: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  await requireAdminPage()
  const { userId } = await params
  const d = await memberDetail(userId)
  if (!d) notFound()
  const r = rangeFrom(await searchParams)
  const f = { from: r.from, to: r.to, userId }
  const [days, rows, labels] = await Promise.all([usageByDay(f), usageRows(f, 100), getTierLabels()])
  const a = d.allowance
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/ai/usage" className="text-sm text-white/50 hover:text-white">← Usage</Link>
          <h2 className="mt-1 text-xl font-semibold">{d.user.name ? `${d.user.name} · ` : ''}{d.user.email}</h2>
          <p className="text-sm text-white/50">{(labels as Record<string, string>)[d.user.tier] ?? d.user.tier} · {fmt(d.conversations)} saved conversation{d.conversations === 1 ? '' : 's'}</p>
        </div>
        <ExportLink href={hrefWith('/api/admin/ai/usage/export', { from: r.fromStr, to: r.toStr, userId })} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={`Used in ${a.period}`} value={fmt(a.used)} tone="brand" />
        <StatCard label="Allowance" value={a.limit === null ? 'Unlimited' : fmt(a.limit)} hint={a.source === 'tier' ? 'From their level' : a.source === 'custom' ? 'Custom override' : 'Unlimited'} />
        <StatCard label="Left" value={a.remaining === null ? 'Unlimited' : fmt(a.remaining)} tone={a.remaining === 0 ? 'warn' : undefined} />
        <StatCard label="Resets" value={new Date(a.resetsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} />
      </div>
      <MemberOverrideForm userId={userId} initial={d.override} />
      <DayBars days={days} />
      <SmallTable
        title="Latest calls"
        cols={['When', 'Assistant', 'Tokens (in / out)', 'Status']}
        rows={rows.map((x) => [
          fmtDateTime(x.createdAt),
          x.assistantKey,
          `${fmt(x.inputTokens)} / ${fmt(x.outputTokens)}${x.estimated ? ' (est.)' : ''}`,
          x.status === 'OK' ? 'OK' : (x.errorCode ?? 'Error'),
        ])}
        empty="No calls in this range."
      />
    </div>
  )
}
