import Link from 'next/link'
import { Search } from 'lucide-react'
import { VIP_COPY } from '@/lib/vip/copy'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listMembers, type DirectoryFilter, type DirectorySort } from '@/lib/vip/members'
import { PRESENCE_LABEL, viewerSeesPresence } from '@/lib/vip/presence'
import { getTierLabels } from '@/lib/tier-benefits'
import { cn } from '@/lib/utils'
import { blockedIdSet } from '@/lib/vip/blocks'
import { Avatar, EmptyState, PageHeader, TierBadge } from '@/components/vip/ui'
import { art } from '@/lib/vip/art'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Members' }

const TIERS = ['CLUB', 'PLUS', 'PREMIUM'] as const
const FILTERS: Array<{ key: DirectoryFilter; label: string }> = [
  { key: 'all', label: 'Everyone' },
  { key: 'active', label: 'Active this week' },
  { key: 'new', label: 'New this month' },
]
const SORTS: Array<{ key: DirectorySort; label: string }> = [
  { key: 'newest', label: 'Newest' },
  { key: 'active', label: 'Recently active' },
  { key: 'name', label: 'Name' },
]

export default async function MembersPage({ searchParams }: { searchParams: Promise<{ q?: string; tier?: string; filter?: string; sort?: string }> }) {
  const viewer = await requireVipPage('community')
  const sp = await searchParams
  const q = sp.q
  const tier = (TIERS as readonly string[]).includes(sp.tier ?? '') ? (sp.tier as (typeof TIERS)[number]) : null
  const filter: DirectoryFilter = FILTERS.some((f) => f.key === sp.filter) ? (sp.filter as DirectoryFilter) : 'all'
  const sort: DirectorySort = SORTS.some((f) => f.key === sp.sort) ? (sp.sort as DirectorySort) : 'newest'
  const [tierNames, seesPresence] = await Promise.all([getTierLabels(), viewerSeesPresence(viewer.userId)])
  const members = await listMembers(q, { excludeIds: await blockedIdSet(viewer.userId), tier, filter: seesPresence || filter !== 'active' ? filter : 'all', sort: seesPresence || sort !== 'active' ? sort : 'newest', withPresence: seesPresence })
  const href = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams()
    const cur: Record<string, string | null> = { q: q ?? null, tier, filter: filter === 'all' ? null : filter, sort: sort === 'newest' ? null : sort, ...patch }
    for (const [k, v] of Object.entries(cur)) if (v) next.set(k, v)
    const qs = next.toString()
    return qs ? `/members?${qs}` : '/members'
  }
  const chip = (on: boolean) =>
    cn('vip-focus shrink-0 rounded-full border px-3 py-1.5 text-[13px] font-medium', on ? 'border-white/25 bg-white/[0.1] text-white' : 'border-white/10 text-white/60 hover:text-white')

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader art={art('hdr-members')} title="Members">
        <span className="text-sm text-white/50">{members.length} shown</span>
      </PageHeader>
      <form action="/members" method="get" role="search" className="mb-3">
        {tier && <input type="hidden" name="tier" value={tier} />}
        {filter !== 'all' && <input type="hidden" name="filter" value={filter} />}
        {sort !== 'newest' && <input type="hidden" name="sort" value={sort} />}
        <label className="relative block">
          <span className="sr-only">Search members</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden="true" />
          <input
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Search by name, username or interest"
            className="vip-focus h-11 w-full rounded-xl border border-white/10 bg-white/[0.05] pl-9 pr-3 text-sm text-white placeholder:text-white/40"
          />
        </label>
      </form>
      <div className="mb-5 space-y-2">
        <nav aria-label="Filter members" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {FILTERS.filter((f) => f.key !== 'active' || seesPresence).map((f) => (
            <Link key={f.key} href={href({ filter: f.key === 'all' ? null : f.key })} aria-current={filter === f.key ? 'page' : undefined} className={chip(filter === f.key)}>
              {f.label}
            </Link>
          ))}
          <span className="mx-1 w-px shrink-0 bg-white/10" aria-hidden="true" />
          <Link href={href({ tier: null })} aria-current={!tier ? 'page' : undefined} className={chip(!tier)}>Any level</Link>
          {TIERS.map((t) => (
            <Link key={t} href={href({ tier: t })} aria-current={tier === t ? 'page' : undefined} className={chip(tier === t)}>
              {tierNames[t]}
            </Link>
          ))}
        </nav>
        <nav aria-label="Sort members" className="flex flex-wrap items-center gap-1.5 text-xs text-white/50">
          <span>Sort:</span>
          {SORTS.filter((o) => o.key !== 'active' || seesPresence).map((o) => (
            <Link key={o.key} href={href({ sort: o.key === 'newest' ? null : o.key })} aria-current={sort === o.key ? 'page' : undefined} className={cn('vip-focus rounded px-1.5 py-0.5', sort === o.key ? 'bg-white/[0.08] text-white' : 'hover:text-white')}>
              {o.label}
            </Link>
          ))}
        </nav>
      </div>
      {members.length === 0 ? (
        <EmptyState title={VIP_COPY.empty.members.title}>{VIP_COPY.empty.members.body}</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {members.map((m) => (
            <li key={m.id}>
              <Link href={`/members/${m.id}`} className="vip-surface vip-focus flex items-center gap-3 p-4 transition-colors hover:bg-white/[0.04]">
                <Avatar name={m.displayName} src={m.avatarUrl} size={46} />
                <div className="min-w-0">
                  <p className="truncate font-semibold">{m.displayName}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <TierBadge tier={m.tier} admin={m.isAdmin} />
                    {m.username && <span className="truncate text-xs text-white/45">@{m.username}</span>}
                  </div>
                  {m.presence && (
                    <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-emerald-200/90">
                      <span className={m.presence === 'now' ? 'h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]' : 'h-2 w-2 rounded-full bg-emerald-400/45'} aria-hidden="true" />
                      {PRESENCE_LABEL[m.presence]}
                    </p>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
